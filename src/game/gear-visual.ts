import * as T from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Actor } from './actor'
import { CATALOG_MODELS, ITEM_MODEL_NAMES, itemModelUrl } from './assets'
import { dress, surfaceOf, type Surface } from './gear-surface'
import { BASE_BY_ID, RARITY_COLORS, SLOTS, UNIQUE_BY_ID, type ArmorWeight, type BaseDef, type ItemInstance, type Slot } from './items'

type Equipped = Partial<Record<Slot, ItemInstance>>
type Rarity = ItemInstance['rarity']

// Catalog index of the bow. actors.ts loadout puts the bow on HandL, so an offhand rides the Back bone instead (Critic H9).
const BOW_SCHOOL = 3
// shortcut: a failed model is retried only on the next attach after this long (gear change), never per frame (Critic M6); add backoff if
// files ever go missing in production
const FORGED_RETRY_MS = 30_000

// Forged-GLB cache by model file. One request at a time per file (B actors.ts:156 re-requested every frame).
type Forged = T.Group | 'loading' | { failedAt: number }
const forged = new Map<string, Forged>()
const halves = new Map<string, T.Group>()
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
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
  'shield-chimalli': { p: [-0.09, -0.2, -0.09], r: [0.1, -2.33, 0], s: 0.88 }, // the face (+Z) looks out from the left forearm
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

// ---------- procedural pieces ----------
// Every geometry and material is built once and shared (module caches below), so a piece costs a handful of meshes, never new GPU buffers,
// and nothing here is ever disposed: `shared` marks them for dispose() and the icon and doll renderers.
const shared = new WeakSet<object>()
const geos = new Map<string, T.BufferGeometry>()
function geo(key: string, make: () => T.BufferGeometry): T.BufferGeometry {
  let g = geos.get(key)
  if (!g) {
    g = make()
    shared.add(g)
    geos.set(key, g)
  }
  return g
}
const mats = new Map<string, T.MeshStandardMaterial>()
// glow > 0 makes the material emit its own colour (rarity accents, gems)
function mat(color: number | string, metalness = 0.08, roughness = 0.75, glow = 0, wear?: ArmorWeight): T.MeshStandardMaterial {
  const key = `${color}|${metalness}|${roughness}|${glow}|${wear ?? ''}`
  let m = mats.get(key)
  if (!m) {
    m = new T.MeshStandardMaterial({
      color,
      metalness,
      roughness,
      side: T.DoubleSide,
      emissive: glow ? color : 0x000000,
      emissiveIntensity: glow,
    })
    // every piece gets its surface (gear-surface.ts) from what it is; glowing gems stay clean
    const surface: Surface | undefined =
      metalness >= 0.5 ? 'metal' : glow ? undefined : wear === 'cloth' || roughness >= 0.9 ? 'soft-cloth' : roughness >= 0.6 ? 'soft-hide' : 'gloss'
    if (surface) dress(m, surface)
    shared.add(m)
    mats.set(key, m)
  }
  return m
}
type V3 = [number, number, number]
const cyl = (rt: number, rb: number, h: number, seg = 14, sz = 1) =>
  geo(`cyl${rt}/${rb}/${h}/${seg}/${sz}`, () => new T.CylinderGeometry(rt, rb, h, seg, 1, true).scale(1, 1, sz))
const disc = (r: number, h: number, seg = 18) => geo(`disc${r}/${h}`, () => new T.CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2)) // axis Z
const cap = (r: number, theta = Math.PI / 2, seg = 12) => geo(`cap${r}/${theta}/${seg}`, () => new T.SphereGeometry(r, seg, Math.ceil(seg / 2), 0, Math.PI * 2, 0, theta))
// A slice of a frustum from angle `start` (0 = +Z, PI = the front, -Z) over `len` radians: a plate that bulges forward
const arc = (rt: number, rb: number, h: number, start: number, len: number, sz = 1) =>
  geo(`arc${rt}/${rb}/${h}/${start}/${len}/${sz}`, () => new T.CylinderGeometry(rt, rb, h, 14, 1, true, start, len).scale(1, 1, sz))
const ball = (r: number) => geo(`ball${r}`, () => new T.SphereGeometry(r, 8, 6))
const box = (w: number, h: number, d: number) => geo(`box${w}/${h}/${d}`, () => new T.BoxGeometry(w, h, d))
const band = (r: number, t: number, seg = 18) => geo(`band${r}/${t}`, () => new T.TorusGeometry(r, t, 3, Math.min(seg, 14)).rotateX(Math.PI / 2)) // lies flat (axis Y)
const hoop = (r: number, t: number, seg = 22) => geo(`hoop${r}/${t}`, () => new T.TorusGeometry(r, t, 5, Math.min(seg, 16))) // stands up (axis Z)
const cone = (r: number, h: number, seg = 7) => geo(`cone${r}/${h}`, () => new T.ConeGeometry(r, h, seg))
const gemG = (r: number) => geo(`gem${r}`, () => new T.OctahedronGeometry(r))
const rock = (r: number) => geo(`rock${r}`, () => new T.IcosahedronGeometry(r, 0))

function mesh(g: T.BufferGeometry, m: T.Material, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s?: V3): T.Mesh {
  const o = new T.Mesh(g, m)
  o.position.set(...p)
  o.rotation.set(...r)
  if (s) o.scale.set(...s)
  o.castShadow = true
  return o
}
// A thin rod between two points (cords, straps)
function rod(a: V3, b: V3, r: number, m: T.Material): T.Mesh {
  const va = new T.Vector3(...a),
    d = new T.Vector3(...b).sub(va),
    o = new T.Mesh(geo(`rod${r}`, () => new T.CylinderGeometry(r, r, 1, 5)), m)
  o.position.copy(va).addScaledVector(d, 0.5)
  o.scale.y = d.length()
  o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize())
  o.castShadow = true
  return o
}

// Palettes per weight, one entry per tier 1..5. Cloth: undyed cotton, ochre, indigo, crimson, royal violet. Hide: tan, dark, iguana green,
// jaguar gold, night black. Plate: copper, iron, steel, Toledo steel, gilded.
const PAL: Record<ArmorWeight, { main: number[]; trim: number[] }> = {
  cloth: {
    main: [0xe0d6b6, 0xd0a64a, 0x38577f, 0xa03a3c, 0x66408c],
    trim: [0xb98a50, 0x2f8f86, 0xe0c46a, 0xe8c45a, 0xf2d77c],
  },
  hide: {
    main: [0xa8774a, 0x71492a, 0x586c3b, 0xc5912f, 0x2b2622],
    trim: [0x6d4a2c, 0x3b2616, 0xb08a4c, 0x3b2a1a, 0xe2b650],
  },
  plate: {
    main: [0x8a939c, 0x929ba4, 0x9ca5ae, 0xaab6c3, 0xc3ced9], // steel, a little brighter and bluer a tier up (never above #c9d2da)
    trim: [0x6b5030, 0x5b6068, 0xa88a3c, 0xd0a84c, 0xe8c45a], // bronze, dark iron, brass, gold
  },
}
const GEM_TIER = [0x2fb5a3, 0x3fa9d8, 0xe0a030, 0xe0573a, 0xffd24c]
const GLOW: Record<Rarity, number> = { normal: 0, magic: 0.3, rare: 0.4, legendary: 0.55, unique: 0.5, set: 0.5, ancestral: 0.8 }

interface Look {
  w: ArmorWeight
  t: number // tier 1..5
  main: T.Material
  trim: T.Material
  dark: T.Material
  gold: T.Material
  acc: T.Material // the rarity accent (the trim colour on a normal item)
  gem: T.Material
}
function lookOf(base: BaseDef, rarity: Rarity): Look {
  const w = base.weight ?? 'hide',
    t = Math.max(1, Math.min(5, base.tier ?? 1)),
    p = PAL[w],
    metal = w === 'plate',
    rc = RARITY_COLORS[rarity],
    glow = GLOW[rarity]
  const rough = metal ? 0.42 - 0.01 * t : w === 'hide' ? 0.78 : 0.9,
    mt = metal ? 0.75 : w === 'hide' ? 0.04 : 0.02
  const main = mat(p.main[t - 1], mt, rough, 0, w),
    trim = mat(p.trim[t - 1], w === 'plate' ? 0.7 : 0.1, w === 'plate' ? 0.38 : 0.7)
  return {
    w,
    t,
    main,
    trim,
    dark: mat(w === 'plate' ? 0x22252a : 0x2e2318, 0.15, 0.8),
    gold: mat(0xe0b455, 0.62, 0.34),
    acc: glow ? mat(rc.hex, 0.3, 0.4, glow) : trim,
    gem: mat(glow ? rc.hex : GEM_TIER[t - 1], 0.2, 0.25, glow ? 0.7 : 0.45),
  }
}

// Each builder returns a piece in the local space of the bone it rides; s is the side (+1 right, -1 left).
function helm(l: Look): T.Group {
  const g = new T.Group(),
    { w, t, main, trim, gold, acc, gem } = l
  if (w === 'cloth') {
    g.add(mesh(cap(0.126, 1.2), main, [0, 0.135, 0.008]), mesh(band(0.121, 0.013), trim, [0, 0.172, 0.006]))
    if (t >= 2) g.add(mesh(band(0.124, 0.006), acc, [0, 0.19, 0.006]))
    if (t >= 3) for (const x of [-1, 0, 1]) g.add(mesh(cone(0.017, 0.15, 6), x ? trim : gem, [x * 0.05, 0.27, 0.075], [0.75, 0, -x * 0.35]))
    if (t >= 4) g.add(mesh(ball(0.02), gold, [0, 0.19, -0.122]))
    if (t >= 5) g.add(mesh(cone(0.012, 0.1, 5), gold, [-0.1, 0.2, 0.0], [0, 0, 0.9]), mesh(cone(0.012, 0.1, 5), gold, [0.1, 0.2, 0.0], [0, 0, -0.9]))
  } else if (w === 'hide') {
    g.add(
      mesh(cap(0.131, 1.75), main, [0, 0.135, 0.012]),
      mesh(geo('drape', () => new T.CylinderGeometry(0.128, 0.1, 0.24, 14, 1, true, -Math.PI / 2, Math.PI)), main, [0, 0.015, 0.01]),
      mesh(band(0.128, 0.011), trim, [0, 0.17, 0.012]),
    )
    if (t >= 2) g.add(mesh(band(0.1, 0.01), trim, [0, -0.09, 0.01]))
    if (t >= 3) for (const x of [-1, 1]) g.add(mesh(cone(0.034, 0.07, 6), main, [x * 0.08, 0.27, 0.0], [0, 0, -x * 0.3]), mesh(cone(0.018, 0.045, 6), trim, [x * 0.08, 0.268, -0.012], [0, 0, -x * 0.3]))
    if (t >= 5) for (const x of [-1, 1]) g.add(mesh(ball(0.014), gold, [x * 0.118, 0.07, -0.02]))
  } else {
    g.add(mesh(cap(0.13, 1.5), main, [0, 0.135, 0.012]), mesh(band(0.128, 0.011), trim, [0, 0.145, 0.012]))
    g.add(mesh(box(0.014, 0.05, 0.22), trim, [0, 0.272, 0.014])) // comb
    if (t >= 2) g.add(mesh(box(0.016, 0.1, 0.014), main, [0, 0.1, -0.13])) // nose bar
    if (t >= 3) for (const x of [-1, 1]) g.add(mesh(box(0.012, 0.09, 0.11), main, [x * 0.114, 0.085, 0.0]))
    if (t >= 4) g.add(mesh(cone(0.034, 0.17, 7), acc, [0, 0.32, 0.075], [0.55, 0, 0]))
    if (t >= 5) g.add(mesh(band(0.131, 0.007), gold, [0, 0.165, 0.012]), mesh(gemG(0.022), gem, [0, 0.2, -0.128]))
  }
  return g
}

// A torso shell that tapers from the ribs to the waist (two stacked frusta, ellipse sz deep): radii at the shoulder line, ribs and belt.
function shell(g: T.Group, m: T.Material, rTop: number, rRib: number, rWaist: number, sz = 0.86) {
  g.add(mesh(cyl(rRib, rWaist, 0.2, 20, sz), m, [0, -0.12, 0.02]), mesh(cyl(rTop, rRib, 0.21, 20, sz), m, [0, 0.085, 0.02]))
}
// One pauldron lame: a flattened half-sphere tilted down and outward, with an optional rim band on its lower edge.
function lame(r: number, s: number, x: number, y: number, m: T.Material, rim?: T.Material): T.Group {
  const g = new T.Group()
  g.position.set(x * s, y, 0.02)
  g.rotation.z = -s * 0.32
  g.add(mesh(cap(r, Math.PI / 2, 10), m, [0, 0, 0], [0, 0, 0], [1.05, 0.62, 1]))
  if (rim) g.add(mesh(band(r, 0.008), rim, [0, 0, 0], [0, 0, 0], [1.05, 1, 1]))
  return g
}

function chest(l: Look): T.Group {
  const g = new T.Group(),
    { w, t, main, trim, dark, gold, acc, gem } = l
  const ringAt = (r: number, tube: number, m: T.Material, y: number, sz = 0.86) => g.add(mesh(band(r, tube, 22), m, [0, y, 0.02], [0, 0, 0], [1, 1, sz]))
  if (w === 'cloth') {
    shell(g, main, 0.25, 0.262, 0.232)
    ringAt(0.238, 0.016, trim, -0.21)
    g.add(mesh(box(0.065, 0.46, 0.012), trim, [0, -0.01, -0.186], [0, 0, 0.55]))
    if (t >= 2) ringAt(0.252, 0.01, acc, 0.185)
    if (t >= 3) g.add(mesh(cap(0.215, 1.0), main, [0, 0.12, 0.02], [0, 0, 0], [1.22, 0.55, 1.0])) // mantle over the shoulders
    if (t >= 4) g.add(mesh(disc(0.06, 0.012), gold, [0, 0.06, -0.205]))
    if (t >= 5) g.add(mesh(gemG(0.026), gem, [0, 0.06, -0.218]), mesh(band(0.25, 0.012, 22), gold, [0, 0.17, 0.02], [0, 0, 0], [1, 1, 0.86]))
  } else if (w === 'hide') {
    shell(g, main, 0.255, 0.268, 0.236)
    ringAt(0.244, 0.018, dark, -0.19) // belt
    g.add(mesh(box(0.02, 0.3, 0.012), trim, [0, 0.03, -0.215])) // lacing
    if (t >= 2) for (const y of [-0.03, 0.05, 0.12]) g.add(mesh(box(0.07, 0.008, 0.01), trim, [0, y, -0.218]))
    if (t >= 3) for (const x of [-1, 1]) g.add(mesh(cap(0.085, 1.4), main, [x * 0.275, 0.07, 0.02], [0, 0, -x * 0.5], [1, 0.75, 1]))
    if (t >= 4) ringAt(0.262, 0.026, mat(0xe9e0cb, 0, 0.95), 0.185) // fur collar
    if (t >= 5) g.add(mesh(disc(0.04, 0.014), gold, [0, -0.19, -0.25]), mesh(gemG(0.02), gem, [0, 0.1, -0.22]))
  } else {
    // Plate cuirass: an oval (0.8 deep) tapered back plate over a dark under-layer, a two-piece breastplate (bulge peaks at the upper chest,
    // falls in toward the plackart) with a ridge, a gorget, pauldrons of 2-3 lames (the widest point), a belt and 2-3 fauld bands flaring back to rib width.
    // Gold/trim only on edges: collar, pauldron rims, belt, fauld hem.
    const edge = t >= 3 ? gold : trim
    g.add(mesh(cyl(0.225, 0.2, 0.4, 16, 0.8), dark, [0, -0.02, 0.02])) // the under-layer shows in the gaps
    shell(g, main, 0.225, 0.245, 0.196, 0.8)
    g.add(mesh(arc(0.255, 0.234, 0.175, Math.PI - 1.0, 2.0, 0.8), main, [0, -0.0125, 0.02])) // lower breastplate, rising to the peak
    g.add(mesh(arc(0.235, 0.255, 0.095, Math.PI - 1.0, 2.0, 0.8), main, [0, 0.1225, 0.02])) // upper chest, easing back to the collar
    g.add(mesh(box(0.022, 0.27, 0.04), trim, [0, 0.035, -0.185])) // central ridge
    g.add(mesh(arc(0.236, 0.213, 0.1, Math.PI - 1.0, 2.0, 0.8), main, [0, -0.135, 0.02])) // plackart
    g.add(mesh(cyl(0.175, 0.23, 0.085, 16, 0.8), main, [0, 0.2, 0.02]), mesh(band(0.175, 0.009, 18), acc, [0, 0.245, 0.02], [0, 0, 0], [1, 1, 0.8])) // gorget + rimmed top
    for (const s of [-1, 1]) {
      g.add(lame(0.118, s, 0.27, 0.105, main, edge), lame(0.108, s, 0.285, 0.058, main, t >= 3 ? gold : undefined))
      if (t >= 3) g.add(lame(0.098, s, 0.298, 0.012, main, gold))
    }
    ringAt(0.2, 0.016, edge, -0.215, 0.8) // belt
    g.add(mesh(box(0.07, 0.05, 0.022), edge, [0, -0.215, -0.16]))
    for (let i = 0; i < (t >= 2 ? 3 : 2); i++) g.add(mesh(cyl(0.206 + i * 0.012, 0.222 + i * 0.012, 0.075, 16, 0.88), main, [0, -0.265 - i * 0.055, 0.02]))
    if (t >= 4) ringAt(0.247, 0.007, gold, -0.4, 0.88) // hem of the lowest band
    if (t >= 5) g.add(mesh(gemG(0.032), gem, [0, 0.07, -0.19]))
  }
  return g
}

function gloves(l: Look, s: number): T.Group {
  const g = new T.Group(),
    { w, t, main, trim, dark, gold, acc, gem } = l,
    hx = s * 0.02
  if (w === 'cloth') {
    for (const [i, y] of [-0.12, -0.17, -0.22, -0.27].entries()) g.add(mesh(band(0.064 - i * 0.002, 0.009), i % 2 ? trim : main, [s * 0.012, y, 0]))
    g.add(mesh(ball(0.056), main, [hx, -0.35, -0.06], [0, 0, 0], [1, 1.2, 1.1]))
    if (t >= 3) g.add(mesh(band(0.058, 0.007), acc, [hx, -0.31, -0.06]))
    if (t >= 4) g.add(mesh(cone(0.014, 0.12, 5), trim, [s * 0.07, -0.2, 0.0], [0, 0, s * 0.2]))
    if (t >= 5) g.add(mesh(ball(0.016), gem, [s * 0.065, -0.12, -0.01]))
  } else if (w === 'hide') {
    g.add(mesh(cyl(0.07, 0.06, 0.17, 12), main, [s * 0.012, -0.2, 0]), mesh(ball(0.058), main, [hx, -0.35, -0.06], [0, 0, 0], [1, 1.2, 1.1]))
    g.add(mesh(band(0.07, 0.01), trim, [s * 0.012, -0.12, 0]))
    if (t >= 2) for (const y of [-0.17, -0.22]) g.add(mesh(ball(0.009), dark, [s * 0.075, y, -0.01]))
    if (t >= 3) g.add(mesh(band(0.06, 0.008), trim, [s * 0.012, -0.28, 0]))
    if (t >= 4) for (const x of [-1, 0, 1]) g.add(mesh(ball(0.011), gold, [hx + x * 0.026, -0.38, -0.1]))
    if (t >= 5) g.add(mesh(gemG(0.017), gem, [s * 0.01, -0.13, -0.074]))
  } else {
    g.add(mesh(cyl(0.075, 0.062, 0.2, 12), main, [s * 0.012, -0.19, 0]), mesh(box(0.09, 0.07, 0.12), main, [hx, -0.35, -0.06]))
    g.add(mesh(band(0.077, 0.01), trim, [s * 0.012, -0.1, 0]), mesh(band(0.066, 0.008), trim, [s * 0.012, -0.28, 0]))
    for (const x of [-1, 0, 1]) g.add(mesh(box(0.022, 0.02, 0.026), trim, [hx + x * 0.027, -0.395, -0.11]))
    if (t >= 3) g.add(mesh(band(0.07, 0.007), acc, [s * 0.012, -0.2, 0]))
    if (t >= 4) for (const x of [-1, 0, 1]) g.add(mesh(cone(0.008, 0.03, 5), gold, [hx + x * 0.027, -0.405, -0.13], [-Math.PI / 2, 0, 0]))
    if (t >= 5) g.add(mesh(gemG(0.02), gem, [s * 0.012, -0.17, -0.078]))
  }
  return g
}

function boots(l: Look): T.Group {
  const g = new T.Group(),
    { w, t, main, trim, dark, gold, acc, gem } = l
  const sole = () => g.add(mesh(box(0.13, 0.016, 0.285), dark, [0, -0.466, -0.04]))
  if (w === 'cloth') {
    sole()
    g.add(mesh(band(0.07, 0.008), trim, [0, -0.4, 0.02]), mesh(band(0.072, 0.008), main, [0, -0.35, 0.025]), mesh(box(0.125, 0.012, 0.03), main, [0, -0.39, -0.07]))
    g.add(mesh(box(0.012, 0.012, 0.15), trim, [0, -0.455, -0.1]))
    if (t >= 2) g.add(mesh(band(0.073, 0.008), acc, [0, -0.3, 0.028]))
    if (t >= 3) g.add(mesh(band(0.072, 0.007), trim, [0, -0.24, 0.03]), mesh(band(0.07, 0.007), main, [0, -0.2, 0.03]))
    if (t >= 4) for (const x of [-1, 1]) g.add(mesh(cone(0.012, 0.09, 5), trim, [x * 0.075, -0.37, 0.05], [0.7, 0, -x * 0.5]))
    if (t >= 5) g.add(mesh(ball(0.018), gem, [0, -0.36, -0.045]), mesh(band(0.074, 0.01), gold, [0, -0.33, 0.026]))
  } else if (w === 'hide') {
    sole()
    g.add(mesh(box(0.125, 0.085, 0.27), main, [0, -0.43, -0.04]), mesh(cyl(0.076, 0.082, 0.26, 14, 1.12), main, [0, -0.29, 0.03]), mesh(band(0.084, 0.01), trim, [0, -0.17, 0.03], [0, 0, 0], [1, 1, 1.1]))
    if (t >= 2) g.add(mesh(box(0.02, 0.2, 0.01), trim, [0, -0.29, -0.052]))
    if (t >= 3) g.add(mesh(band(0.086, 0.02), mat(0xe9e0cb, 0, 0.95), [0, -0.165, 0.03], [0, 0, 0], [1, 1, 1.1]))
    if (t >= 4) g.add(mesh(box(0.13, 0.02, 0.03), trim, [0, -0.39, -0.1]))
    if (t >= 5) g.add(mesh(disc(0.022, 0.01), gold, [0, -0.35, -0.06]), mesh(gemG(0.014), gem, [0, -0.22, -0.056]))
  } else {
    sole()
    g.add(mesh(box(0.125, 0.085, 0.2), main, [0, -0.43, 0.0]), mesh(cap(0.064, Math.PI / 2), main, [0, -0.405, -0.1], [-Math.PI / 2, 0, 0], [1, 1, 1]))
    g.add(mesh(cyl(0.08, 0.086, 0.26, 14, 1.12), main, [0, -0.29, 0.03]), mesh(band(0.088, 0.01), trim, [0, -0.2, 0.03], [0, 0, 0], [1, 1, 1.1]), mesh(band(0.084, 0.01), trim, [0, -0.28, 0.03], [0, 0, 0], [1, 1, 1.1]))
    if (t >= 3) g.add(mesh(band(0.09, 0.008), acc, [0, -0.17, 0.03], [0, 0, 0], [1, 1, 1.1]))
    if (t >= 4) g.add(mesh(cone(0.016, 0.05, 6), gold, [0, -0.43, 0.115], [Math.PI / 2, 0, 0]), mesh(box(0.15, 0.014, 0.05), trim, [0, -0.46, -0.04]))
    if (t >= 5) g.add(mesh(gemG(0.019), gem, [0, -0.39, -0.09]), mesh(band(0.093, 0.012), gold, [0, -0.168, 0.03], [0, 0, 0], [1, 1, 1.1]))
  }
  return g
}

// Legs ride three bones: the thigh on Leg<side> (hip), the shin on Foot<side> (its origin is the knee) and the waist on Torso.
function thigh(l: Look, s: number): T.Group {
  const g = new T.Group(),
    { w, t, main, trim, dark, gold, acc, gem } = l
  if (w === 'cloth') {
    const h = t >= 5 ? 0.36 : 0.28
    g.add(mesh(cyl(0.122, 0.1, h, 14), main, [0, -h / 2 + 0.03, 0.005]), mesh(band(0.102, 0.013), trim, [0, 0.03 - h, 0.005]))
    if (t >= 2) g.add(mesh(band(0.108, 0.007), acc, [0, 0.03 - h + 0.04, 0.005]))
    if (t >= 3) for (const x of [-1, 0, 1]) g.add(mesh(box(0.016, 0.07, 0.008), trim, [x * 0.05, 0.03 - h - 0.03, 0.09]))
    if (t >= 4) g.add(mesh(gemG(0.017), gem, [s * 0.112, -0.1, 0.0]))
  } else if (w === 'hide') {
    g.add(mesh(cyl(0.118, 0.088, 0.46, 14), main, [0, -0.2, 0.005]), mesh(box(0.012, 0.34, 0.01), trim, [s * 0.108, -0.2, 0]))
    g.add(mesh(band(0.118, 0.01), trim, [0, 0.0, 0.005]))
    if (t >= 2) for (const y of [-0.08, -0.18, -0.28]) g.add(mesh(box(0.012, 0.012, 0.02), dark, [s * 0.1, y, 0.04]))
    if (t >= 3) g.add(mesh(band(0.09, 0.009), trim, [0, -0.4, 0.005]))
    if (t >= 4) g.add(mesh(band(0.093, 0.02), mat(0xe9e0cb, 0, 0.95), [0, -0.43, 0.005]))
    if (t >= 5) for (const y of [-0.1, -0.2, -0.3]) g.add(mesh(ball(0.009), gold, [s * 0.112, y, 0.0]))
  } else {
    // Cuisse: a tapered thigh plate (wide at the hip) with a top lame, over a dark under-layer that shows above, below and behind it.
    g.add(mesh(cyl(0.109, 0.089, 0.47, 10), dark, [0, -0.205, 0.005]))
    g.add(mesh(cyl(0.126, 0.098, 0.29, 10, 1.06), main, [0, -0.215, 0.0]))
    g.add(mesh(cyl(0.131, 0.126, 0.06, 10, 1.06), main, [0, -0.085, 0.0])) // top lame
    g.add(mesh(box(0.016, 0.26, 0.024), trim, [0, -0.215, -0.107])) // ridge
    if (t >= 3) g.add(mesh(band(0.099, 0.007), gold, [0, -0.362, 0.0], [0, 0, 0], [1, 1, 1.06]), mesh(band(0.131, 0.007), gold, [0, -0.055, 0.0], [0, 0, 0], [1, 1, 1.06]))
    if (t >= 4) g.add(mesh(disc(0.025, 0.012), gold, [s * 0.126, -0.2, 0.0], [0, Math.PI / 2, 0]))
    if (t >= 5) g.add(mesh(gemG(0.018), gem, [0, -0.1, -0.138]))
  }
  return g
}
function shin(l: Look): T.Group {
  const g = new T.Group(),
    { w, t, main, trim, dark, gold, acc, gem } = l
  if (w === 'cloth') {
    for (const [i, y] of [-0.07, -0.14, -0.21, -0.28].entries()) g.add(mesh(band(0.078 - i * 0.004, 0.009), i % 2 ? trim : main, [0, y, 0.03], [0, 0, 0], [1, 1, 1.12]))
    if (t >= 3) g.add(mesh(band(0.062, 0.008), acc, [0, -0.34, 0.03], [0, 0, 0], [1, 1, 1.12]))
    if (t >= 5) g.add(mesh(ball(0.014), gem, [0, -0.1, -0.045]))
  } else if (w === 'hide') {
    g.add(mesh(cyl(0.086, 0.062, 0.37, 14, 1.15), main, [0, -0.2, 0.03]), mesh(box(0.02, 0.3, 0.01), trim, [0, -0.2, -0.062]))
    if (t >= 2) g.add(mesh(cap(0.07, 1.4), main, [0, 0.0, -0.03], [-Math.PI / 2, 0, 0], [1, 0.6, 1]))
    if (t >= 3) g.add(mesh(band(0.088, 0.009), trim, [0, -0.02, 0.03], [0, 0, 0], [1, 1, 1.15]))
    if (t >= 4) g.add(mesh(band(0.066, 0.009), trim, [0, -0.37, 0.03], [0, 0, 0], [1, 1, 1.15]))
    if (t >= 5) g.add(mesh(gemG(0.015), gem, [0, -0.1, -0.066]))
  } else {
    // Poleyn (flattened knee cap with a side fan) over a dark knee under-layer, then a greave tapering to the ankle with a gap below the knee.
    g.add(mesh(ball(0.066), dark, [0, 0.0, 0.03], [0, 0, 0], [1, 1, 1.05])) // the back of the knee stays dark
    g.add(mesh(cyl(0.072, 0.056, 0.38, 10, 1.12), dark, [0, -0.2, 0.03]))
    g.add(mesh(ball(0.07), main, [0, 0.0, -0.046], [0, 0, 0], [1.05, 0.85, 0.7]))
    for (const x of [-1, 1]) g.add(mesh(cap(0.052, 1.2, 8), trim, [x * 0.075, 0.0, -0.01], [0, 0, -x * Math.PI / 2], [0.7, 0.5, 1.1])) // side fan
    g.add(mesh(cyl(0.088, 0.062, 0.31, 10, 1.12), main, [0, -0.215, 0.028]))
    g.add(mesh(box(0.016, 0.28, 0.022), trim, [0, -0.215, -0.07])) // front ridge
    if (t >= 3) g.add(mesh(band(0.064, 0.007), gold, [0, -0.368, 0.028], [0, 0, 0], [1, 1, 1.12]), mesh(band(0.089, 0.007), gold, [0, -0.062, 0.028], [0, 0, 0], [1, 1, 1.12]))
    if (t >= 4) g.add(mesh(cone(0.018, 0.05, 6), trim, [0, 0.0, -0.1], [-Math.PI / 2, 0, 0]))
    if (t >= 5) g.add(mesh(gemG(0.018), gem, [0, -0.1, -0.088]))
  }
  return g
}
function waist(l: Look): T.Group {
  const g = new T.Group(),
    { w, t, main, trim, dark, gold, acc, gem } = l,
    y = -0.19
  const wrap = (m: T.Material, h: number, yy = y) => g.add(mesh(cyl(0.232, 0.25, h, 20, 0.95), m, [0, yy, 0.01])) // flares toward the hip
  const belt = (m: T.Material, r = 0.24, tube = 0.014, yy = -0.085) => g.add(mesh(band(r, tube, 22), m, [0, yy, 0.01], [0, 0, 0], [1, 1, 0.95]))
  if (w === 'cloth') {
    wrap(main, 0.17)
    belt(trim, 0.24, 0.02)
    g.add(mesh(box(0.15, 0.24, 0.012), main, [0, -0.28, -0.222]), mesh(box(0.15, 0.24, 0.012), main, [0, -0.28, 0.236]), mesh(box(0.15, 0.02, 0.014), trim, [0, -0.38, -0.222]))
    if (t >= 3) g.add(mesh(box(0.05, 0.2, 0.014), trim, [0, -0.27, -0.226]))
    if (t >= 4) belt(acc, 0.241, 0.008, -0.27)
    if (t >= 5) g.add(mesh(gemG(0.024), gem, [0, -0.085, -0.248]))
  } else if (w === 'hide') {
    wrap(main, 0.17)
    belt(dark, 0.242, 0.018)
    g.add(mesh(box(0.14, 0.2, 0.012), main, [0, -0.27, -0.222]), mesh(box(0.14, 0.2, 0.012), main, [0, -0.27, 0.236]), mesh(box(0.14, 0.014, 0.014), trim, [0, -0.37, -0.222]))
    if (t >= 3) belt(trim, 0.243, 0.008, -0.3)
    if (t >= 4) g.add(mesh(disc(0.032, 0.014), gold, [0, -0.085, -0.25]))
    if (t >= 5) g.add(mesh(gemG(0.016), gem, [0, -0.085, -0.26]))
  } else {
    // Hip: a dark under-layer, two flared hip bands below the cuirass's fauld, and front and back tassets hanging over the thighs.
    g.add(mesh(cyl(0.238, 0.226, 0.26, 16, 0.95), dark, [0, -0.26, 0.01]))
    g.add(mesh(cyl(0.246, 0.256, 0.065, 16, 0.95), main, [0, -0.2, 0.01]), mesh(cyl(0.252, 0.262, 0.065, 16, 0.95), main, [0, -0.255, 0.01]))
    for (const x of [-1, 1])
      g.add(mesh(box(0.1, 0.15, 0.014), main, [x * 0.09, -0.35, -0.2], [0.15, 0, x * 0.08]), mesh(box(0.1, 0.15, 0.014), main, [x * 0.09, -0.35, 0.22], [-0.15, 0, -x * 0.08]))
    if (t >= 3) belt(t >= 4 ? gold : trim, 0.253, 0.007, -0.23)
    if (t >= 5) g.add(mesh(gemG(0.022), gem, [0, -0.2, -0.27]))
  }
  return g
}

// Off-hand art is in model space like the forged targe (a disc in XY, the boss toward +Z); worn, it takes that targe's mount.
function offhand(l: Look, base: BaseDef): T.Group {
  const g = new T.Group(),
    { w, t, main, trim, dark, gold, acc, gem } = l
  if (base.family === 'off_totem' || w === 'cloth') {
    g.add(mesh(box(0.24, 0.46, 0.045), main, [0, 0, 0]), mesh(box(0.28, 0.05, 0.055), trim, [0, 0.2, 0]), mesh(box(0.28, 0.05, 0.055), trim, [0, -0.2, 0]))
    for (const x of [-1, 1]) g.add(mesh(gemG(0.03), gem, [x * 0.055, 0.06, 0.03]))
    g.add(mesh(box(0.1, 0.025, 0.02), dark, [0, -0.04, 0.03]), mesh(box(0.035, 0.07, 0.02), trim, [0, 0.02, 0.035]))
    if (t >= 2) g.add(mesh(hoop(0.05, 0.01, 14), trim, [0, 0.29, 0]))
    if (t >= 3) for (const x of [-1, 0, 1]) g.add(mesh(cone(0.02, 0.17, 6), x ? trim : acc, [x * 0.07, 0.33, 0], [0, 0, -x * 0.25]))
    if (t >= 4) g.add(mesh(disc(0.045, 0.014), gold, [0, -0.12, 0.03]))
    if (t >= 5) g.add(mesh(ball(0.025), gem, [0, 0.14, 0.03]))
  } else {
    const r = w === 'hide' ? 0.2 : 0.3
    g.add(mesh(disc(r, 0.04, 26), main), mesh(hoop(r, w === 'hide' ? 0.014 : 0.022, 28), trim, [0, 0, 0.0]))
    g.add(mesh(cap(r * 0.26), t >= 4 ? gold : trim, [0, 0, 0.02], [Math.PI / 2, 0, 0]))
    if (t >= 2) for (const a of [0, Math.PI / 2]) g.add(mesh(box(r * 1.7, 0.03, 0.012), acc, [0, 0, 0.024], [0, 0, a]))
    if (t >= 3) for (let i = 0; i < 8; i++) g.add(mesh(ball(0.014), gold, [Math.cos((i * Math.PI) / 4) * r * 0.78, Math.sin((i * Math.PI) / 4) * r * 0.78, 0.024]))
    if (t >= 4) for (let i = 0; i < 6; i++) g.add(mesh(cone(0.016, 0.07, 5), gold, [Math.cos((i * Math.PI) / 3) * r * 0.5, Math.sin((i * Math.PI) / 3) * r * 0.5, 0.05], [Math.PI / 2, 0, 0]))
    if (t >= 5) g.add(mesh(gemG(r * 0.14), gem, [0, 0, 0.08]))
  }
  return g
}

// id -> [pendant kind, colour] for the 10 amulets; unknown ids draw a plain bead
const AMULETS: Record<string, [string, number]> = {
  a_shell: ['shell', 0xf1e4d0],
  a_tooth: ['tooth', 0xf4efe2],
  a_pearl: ['pearl', 0xf5f3ee],
  a_feather: ['feather', 0x2fa593],
  a_guanin_disc: ['disc', 0xe0b455],
  a_jaguar_fang: ['fang', 0xece3cf],
  a_cemi: ['cemi', 0x8c6b43],
  a_sunstone: ['sun', 0xf08a24],
  a_storm_eye: ['eye', 0x4ab6e8],
  a_ancestor: ['skull', 0xdcd6c6],
}
function amulet(l: Look, base: BaseDef): T.Group {
  const g = new T.Group(),
    [kind, color] = AMULETS[base.id] ?? ['pearl', 0xf5f3ee],
    { gold, gem, acc } = l,
    c = mat(color, 0.1, 0.4),
    z = -0.212
  g.add(rod([0.09, 0.215, -0.125], [0, 0.125, z], 0.0035, gold), rod([-0.09, 0.215, -0.125], [0, 0.125, z], 0.0035, gold))
  const at = (o: T.Mesh) => (o.position.add(new T.Vector3(0, 0.1, z)), g.add(o))
  switch (kind) {
    case 'shell':
      at(mesh(cap(0.04, 1.3), c, [0, 0, 0], [-Math.PI / 2, 0, 0], [1, 1.1, 0.45]))
      break
    case 'tooth':
      at(mesh(cone(0.022, 0.09, 6), c, [0, -0.01, 0], [Math.PI, 0, 0]))
      break
    case 'feather':
      at(mesh(cone(0.026, 0.12, 5), c, [0, -0.015, 0], [Math.PI, 0, 0], [1, 1, 0.3]))
      at(rod([0, 0.03, 0], [0, -0.08, 0], 0.003, gold))
      break
    case 'disc':
      at(mesh(disc(0.042, 0.01), gold))
      at(mesh(ball(0.012), gem, [0, 0, -0.008]))
      break
    case 'fang':
      at(mesh(cone(0.018, 0.08, 6), c, [-0.018, -0.01, 0], [Math.PI, 0, 0.18]))
      at(mesh(cone(0.018, 0.08, 6), c, [0.018, -0.01, 0], [Math.PI, 0, -0.18]))
      break
    case 'cemi':
      at(mesh(box(0.05, 0.065, 0.025), c))
      at(mesh(ball(0.014), gem, [-0.012, 0.008, -0.014]))
      at(mesh(ball(0.014), gem, [0.012, 0.008, -0.014]))
      break
    case 'sun':
      at(mesh(rock(0.032), mat(color, 0.2, 0.3, 0.6)))
      for (let i = 0; i < 8; i++) at(mesh(cone(0.007, 0.03, 4), gold, [Math.cos((i * Math.PI) / 4) * 0.048, Math.sin((i * Math.PI) / 4) * 0.048, 0], [0, 0, (i * Math.PI) / 4 - Math.PI / 2]))
      break
    case 'eye':
      at(mesh(hoop(0.036, 0.007, 16), gold))
      at(mesh(ball(0.02), mat(color, 0.2, 0.2, 0.8), [0, 0, 0.0]))
      break
    case 'skull':
      at(mesh(ball(0.032), c, [0, 0.005, 0], [0, 0, 0], [1, 1.1, 0.9]))
      at(mesh(box(0.034, 0.022, 0.026), c, [0, -0.034, 0]))
      at(mesh(ball(0.009), mat(0x14110e), [-0.012, 0.008, -0.026]))
      at(mesh(ball(0.009), mat(0x14110e), [0.012, 0.008, -0.026]))
      break
    default:
      at(mesh(ball(0.03), c))
  }
  g.add(mesh(ball(0.008), acc, [0, 0.145, z]))
  return g
}

// id -> [stone colour, band colour] for the 12 rings
const RINGS: Record<string, [number, number]> = {
  r_brass: [0xd2a94a, 0xb98a3a],
  r_coral: [0xe8566e, 0xc99b4e],
  r_jade: [0x3fbf7a, 0xc99b4e],
  r_ember: [0xff6a2c, 0x8a5a33],
  r_shell: [0xf1e4d0, 0xb9a98a],
  r_bone: [0xe8e0ce, 0x9a8c74],
  r_obsidian: [0x2a2333, 0x8a8f96],
  r_pearl: [0xf5f3ee, 0xd9c27a],
  r_guanin: [0xffd24c, 0xe0b455],
  r_serpent: [0x38d0a0, 0x3f7a5a],
  r_sun: [0xffa930, 0xe0b455],
  r_ancestor: [0xc9b8ff, 0xd6dde6],
}
// side 0 = a ring standing up for an icon; +-1 = an armlet round that hand's forearm (a finger ring is too small to read on the doll)
function ring(l: Look, base: BaseDef, side: number): T.Group {
  const [stone, bandc] = RINGS[base.id] ?? [0xd2a94a, 0xb98a3a],
    band_ = mat(bandc, 0.65, 0.32),
    st = mat(stone, 0.2, 0.25, l.acc === l.trim ? 0.35 : 0.7),
    g = new T.Group(),
    inner = new T.Group()
  inner.add(mesh(hoop(0.07, 0.012, 24), band_), mesh(gemG(0.026), st, [0, 0.078, 0]), mesh(ball(0.011), l.acc, [0.04, 0.062, 0]), mesh(ball(0.011), l.acc, [-0.04, 0.062, 0]))
  if (side) {
    inner.rotation.x = -Math.PI / 2 // axis Z -> Y, the stone toward -Z (the figure's front)
    inner.position.set(side * 0.016, -0.085, -0.012)
  }
  g.add(inner)
  return g
}

// Variety (SPEC 0.19): the look follows base.weight (silhouette, material) and base.tier (trim, parts, brighter metal, ornaments at 4 and 5);
// the rarity colours the accents and gems. A weapon has no procedural piece (its forged model, or actors.ts's loadout mesh, is drawn).
// view = the side and part a bone takes (attachGear); without it the whole item is assembled for a display (icons, the item viewer).
export type PieceView = { side: 1 | -1 | 0; part?: number }
export function procedural(slot: Slot, base: BaseDef, rarity: ItemInstance['rarity'], view?: PieceView): T.Group {
  const l = lookOf(base, rarity),
    g = new T.Group(),
    sides: (1 | -1)[] = view && view.side ? [view.side] : [1, -1]
  switch (slot) {
    case 'offhand': {
      g.add(offhand(l, base))
      if (view) {
        const m = view.part ? SLUNG : MOUNT['shield-chimalli']
        g.position.set(...m.p)
        g.rotation.set(...m.r)
        g.scale.setScalar(m.s)
      }
      break
    }
    case 'helm':
      g.add(helm(l))
      break
    case 'chest':
      g.add(chest(l))
      break
    case 'gloves':
      for (const s of sides) {
        const p = gloves(l, s)
        if (!view) p.position.x = s * 0.13
        g.add(p)
      }
      break
    case 'boots':
      for (const s of sides) {
        const p = boots(l)
        if (!view) p.position.x = s * 0.12
        g.add(p)
      }
      break
    case 'legs':
      if (!view) {
        g.add(waist(l))
        g.children[0].position.y = 0.06
        for (const s of sides) {
          const leg = new T.Group(),
            sh = shin(l)
          sh.position.set(0, -0.409, -0.017)
          leg.add(thigh(l, s), sh)
          leg.position.x = s * 0.095
          g.add(leg)
        }
      } else if (view.part === 2) g.add(waist(l))
      else g.add(view.part === 1 ? shin(l) : thigh(l, view.side || 1))
      break
    case 'amulet':
      g.add(amulet(l, base))
      break
    case 'ring1':
    case 'ring2':
      g.add(ring(l, base, view?.side ?? 0))
      break
  }
  return g
}

// Candidate bones per object; the first one the figure has wins. Gloves and boots take one piece per side (right first), legs a thigh and
// a shin per side plus the waist (the Foot<side> bone's origin is the knee: actor.ts attaches it to the knee joint).
// The weapon mounts inside actors.ts's loadout group of its school (`Weapon<i>`), so it draws and stows with it.
type Mounting = { bones: string[]; side: 1 | -1 | 0; part?: number }
// An off-hand on the back (a bow is drawn): undoes the slant of the `Back` bone, so it hangs upright with its face to the rear.
const SLUNG: Mount = { p: [0, 0, 0], r: [1.268, -0.108, 0.334], s: 0.88 }
function mountsOf(slot: Slot, weapon: number, school: number | undefined): Mounting[] {
  switch (slot) {
    case 'weapon':
      return school === undefined ? [] : [{ bones: ['Weapon' + school], side: 0 }]
    case 'offhand':
      return [weapon === BOW_SCHOOL ? { bones: ['Back'], side: 0, part: 1 } : { bones: ['HandL'], side: 0 }]
    case 'helm':
      return [{ bones: ['Head'], side: 0 }]
    case 'amulet': // hangs on the chest, so the head turn does not swing it
    case 'chest':
      return [{ bones: ['Chest', 'Torso'], side: 0 }] // actor.ts:171 falls back to Torso when there is no Chest bone
    case 'gloves':
      return [
        { bones: ['HandR'], side: 1 },
        { bones: ['HandL'], side: -1 },
      ]
    case 'legs':
      return [
        { bones: ['LegR'], side: 1, part: 0 },
        { bones: ['FootR', 'LegR'], side: 1, part: 1 },
        { bones: ['LegL'], side: -1, part: 0 },
        { bones: ['FootL', 'LegL'], side: -1, part: 1 },
        { bones: ['Torso'], side: 0, part: 2 },
      ]
    case 'boots':
      return [
        { bones: ['FootR', 'LegR'], side: 1 },
        { bones: ['FootL', 'LegL'], side: -1 },
      ]
    case 'ring1':
      return [{ bones: ['HandL'], side: -1 }]
    case 'ring2':
      return [{ bones: ['HandR'], side: 1 }]
    default:
      return []
  }
}

function dispose(o: T.Object3D) {
  if (o.userData.forged) return // a forged clone shares its cached geometry and materials
  o.traverse((c) => {
    if (c instanceof T.Mesh) {
      const m = c.material as T.Material
      if (!shared.has(c.geometry)) c.geometry.dispose()
      if (!shared.has(m)) m.dispose()
    }
  })
}

// Catalogue models are built where they are worn: only what a hand holds (its school's or the targe's grip) and a ring, which turns from
// standing up for a picture to lying round the forearm, need a mount.
function mountOf(name: string, base: BaseDef, side: 1 | -1 | 0, part?: number): Mount | undefined {
  if (base.slot === 'offhand') return part ? SLUNG : MOUNT['shield-chimalli']
  if (MOUNT[name]) return MOUNT[name]
  if (base.slot === 'weapon' && base.family) return MOUNT[ITEM_MODEL_NAMES[base.family]]
  if (base.slot === 'ring1') return { p: [side * 0.016, -0.085, -0.012], r: [-Math.PI / 2, 0, 0], s: 1 }
  return undefined
}

// The node of a catalogue model one bone takes: gloves and boots R or L, legs a thigh, a shin or the waist; the whole scene otherwise.
function partOf(scene: T.Group, slot: Slot, side: 1 | -1 | 0, part = 0): T.Object3D | undefined {
  if (slot !== 'gloves' && slot !== 'boots' && slot !== 'legs') return scene
  const hand = side > 0 ? 'R' : 'L'
  return scene.getObjectByName(slot !== 'legs' ? hand : part === 2 ? 'waist' : (part ? 'shin' : 'thigh') + hand)
}

// Catalogue models name two materials for the rarity to colour: acc (trim) and gem. A normal item keeps the model's own, and so does a unique.
function tint(piece: T.Object3D, item: Pick<ItemInstance, 'uniqueId' | 'rarity'>) {
  if (item.uniqueId || !GLOW[item.rarity]) return
  const { hex } = RARITY_COLORS[item.rarity]
  piece.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const name = (o.material as T.Material).name
    if (name === 'acc') o.material = mat(hex, 0.6, 0.38, GLOW[item.rarity] * 0.6) // tinted metal with a low light, not a flat lamp
    else if (name === 'gem') o.material = mat(hex, 0.2, 0.25, 0.7)
  })
}

// Light carried by a piece's own veins and edges, on top of its surface; nothing below legendary has it
const LIGHT: Partial<Record<Rarity, number>> = { legendary: 0.5, unique: 0.6, ancestral: 0.75 }
const dressed = new Map<string, T.Material>()
// A forged clone's materials, swapped for surfaced copies (one per source material, surface and light, shared like the originals).
function finish(piece: T.Object3D, item: Pick<ItemInstance, 'uniqueId' | 'rarity'>, base: BaseDef) {
  const light = item.uniqueId && UNIQUE_BY_ID[item.uniqueId]?.mythic ? 1 : (LIGHT[item.rarity] ?? 0)
  piece.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const src = o.material as T.MeshStandardMaterial,
      surface = surfaceOf(src.name, base.weight)
    if (!surface) return
    const key = `${src.uuid}|${surface}|${light ? item.rarity + light : ''}`
    let m = dressed.get(key)
    if (!m) {
      const copy = src.clone()
      dress(copy, surface, light ? new T.Color(RARITY_COLORS[item.rarity].hex).multiplyScalar(light) : undefined)
      shared.add(copy)
      dressed.set(key, (m = copy))
    }
    o.material = m
  })
}

// A forged piece placed for its bone; the older paired models are cut in half per side.
function forgedPiece(name: string, scene: T.Group, item: ItemInstance, base: BaseDef, { side, part }: Mounting): T.Object3D | undefined {
  const catalog = CATALOG_MODELS.has(name),
    src = catalog ? partOf(scene, base.slot, side, part) : side && PAIRED.has(name) ? half(name, scene, side) : scene
  if (!src) return undefined
  const piece = src.clone(true)
  piece.position.set(0, 0, 0) // a part stands at its place in the picture; worn, the bone holds that place
  const m = mountOf(name, base, side, part)
  if (m) {
    piece.position.set(...m.p)
    piece.rotation.set(...m.r)
    piece.scale.setScalar(m.s)
  }
  if (catalog) tint(piece, item)
  finish(piece, item, base)
  piece.userData.forged = true
  return piece
}

// A display copy of an item's model: the forged scene when loaded, else the procedural piece (the whole pair or outfit for gloves, boots
// and legs), turned to face +Z. 'loading' while a forged model is still on its way (ask again later). Geometries and materials are shared
// with the caches: never dispose them.
export function itemDisplay(item: Pick<ItemInstance, 'baseId' | 'uniqueId' | 'rarity'>): T.Group | 'loading' {
  const base = BASE_BY_ID[item.baseId],
    turn = new T.Group()
  if (!base) return turn
  const key = itemModelKey(item),
    got = key ? requestForged(key) : 'failed',
    catalog = !!key && got instanceof T.Group && CATALOG_MODELS.has(ITEM_MODEL_NAMES[key])
  if (got === 'loading') return 'loading'
  const obj = got instanceof T.Group ? got.clone(true) : procedural(base.slot, base, item.rarity)
  if (catalog) {
    obj.getObjectByName('back')?.removeFromParent() // the cord behind the neck shows only when worn
    tint(obj, item)
  }
  if (got instanceof T.Group) finish(obj, item, base)
  turn.add(obj)
  // The figure's front is -Z, the viewer sits on +Z; what a hand holds and the catalogue rings are built facing the viewer
  if (base.slot !== 'weapon' && base.slot !== 'offhand' && !(catalog && base.slot === 'ring1')) turn.rotation.y = Math.PI
  if (base.slot === 'gloves' && !catalog) turn.rotation.z = Math.PI // fingers up
  return turn
}

// The same for the icon renderer: weapons slanted, centred and scaled into a unit box.
export function itemThumbGroup(item: Pick<ItemInstance, 'baseId' | 'uniqueId' | 'rarity'>): T.Group | 'loading' {
  const out = new T.Group(),
    turn = itemDisplay(item)
  if (turn === 'loading') return turn
  if (BASE_BY_ID[item.baseId]?.slot === 'weapon') turn.rotation.z = -Math.PI / 4
  const box = new T.Box3().setFromObject(turn)
  if (box.isEmpty()) return out
  const size = box.getSize(new T.Vector3()),
    k = 1 / Math.max(size.x, size.y, size.z, 0.01),
    fit = new T.Group()
  fit.add(turn)
  fit.scale.setScalar(k)
  fit.position.copy(box.getCenter(new T.Vector3())).multiplyScalar(-k)
  out.add(fit)
  return out
}

// Remove every piece attachGear mounted and forget the actor (a doll that is closing). Shared geometry and materials stay.
export function detachGear(actor: Actor): void {
  worn.delete(actor)
  waiting.delete(actor)
  const stale: T.Object3D[] = []
  actor.figure.traverse((o) => {
    if (o.userData.slot) stale.push(o)
  })
  for (const o of stale) {
    o.removeFromParent()
    dispose(o)
  }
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
    for (const m of mountsOf(slot, weapon, base.weaponSchool)) {
      const bone = m.bones.map((n) => figure.getObjectByName(n)).find((b) => b !== undefined)
      if (!bone) continue
      const piece = (name && scene instanceof T.Group && forgedPiece(name, scene, item, base, m)) || procedural(slot, base, item.rarity, { side: m.side, part: m.part })
      if (slot === 'weapon') bone.children.forEach((c) => (c.visible = false))
      piece.userData.slot = slot
      bone.add(piece)
    }
  }
  if (pending) waiting.add(actor)
}
