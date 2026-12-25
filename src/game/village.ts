import { around, height, shape } from './shapes'
import { changes, deepest, gap as partGap, HERO, part as boxPart, rock as stonePart, STEP, type Part } from './solids'
import { stoneForm, stoneWide } from './moulds'
import * as T from 'three'
import type { Assets } from './assets'
import {
  bare,
  daylight,
  digSite,
  dist,
  ground,
  noise,
  outpost,
  place,
  rand,
  road,
  tau,
  temple,
  type Point,
  type Site,
} from './world'
import { canopy, grove, palmGeometry, sprays, type Scatter } from './foliage'
import { nativeGrove } from './flora-runtime'
import { barrierId, cutKeys, states, subKey, type Kind, type ScarEvent } from './scars'
import { campfire, market, markers, type POI } from './places'
import type { Barrier } from './simulation'
import { wildCuts, wildProps } from './wild-scenery'
import { wildSites } from './wilds'
import type { WildSite } from './wilds'
import { weatheredStone } from './materials'
import { floraFill, type FillKind } from './flora-fill'
import { atLandmark, landmarks, trailAt } from './flora-trails'
import { boulderScan, dressStone, logEnds, SCANS, scanSpots, wildScans } from './scan-kit'
import { woodForm, woodWide } from './wood-forms'
import { approachCuts, onPaving, stairFoot, templeApproach } from './temple-approach'
import { banners, heliconia, potCluster, weatherHuts } from './props-village'
import { mergeStill } from './still-merge'

export function install(
  parent: T.Object3D,
  source: T.Object3D,
  p: Point,
  y: number,
  rotation = 0,
  scale = 1,
) {
  const o = source.clone()
  o.position.set(p.x, y, p.z)
  o.rotation.y = rotation
  o.scale.setScalar(scale)
  parent.add(o)
  return o
}
export function texturedBlock(
  parent: T.Object3D,
  mat: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  scale = 3.6,
) {
  const g = new T.BoxGeometry(w, h, d),
    uv = g.attributes.uv
  for (let k = 0; k < uv.count; k++) {
    const side = Math.floor(k / 8)
    uv.setXY(k, (uv.getX(k) * (side === 0 ? d : w)) / scale, (uv.getY(k) * (side === 1 ? d : h)) / scale)
  }
  const obj = new T.Mesh(g, mat)
  obj.position.set(x, y, z)
  obj.receiveShadow = obj.castShadow = true
  parent.add(obj)
  return obj
}
const matted = new WeakSet<Assets>()
/** The huts' doorways are drawn open and nobody gets in: a woven mat of the house's cane hangs in each. It is part of the model, so every copy has it, the charred one too */
export function closeDoors(assets: Assets) {
  if (matted.has(assets)) return
  matted.add(assets)
  const leaf = new T.BoxGeometry(1, 1, 0.08)
  leaf.userData.sharedAsset = true
  let cane: T.Material | undefined
  assets.house.traverse((o) => { if (o instanceof T.Mesh && (o.material as T.Material).name === 'cane') cane = o.material as T.Material })
  cane ??= new T.MeshStandardMaterial({ map: assets.textures.bark })
  for (const [hut, wide, high, z] of [[assets.house, 2.2, 2.65, 2.68], [assets.models.bohio, 2.05, 2.35, 2.9]] as const) {
    if (!hut) continue
    const mat = new T.Mesh(leaf, cane)
    mat.name = 'door-mat'
    mat.position.set(0, high / 2 - 0.1, z)
    mat.scale.set(wide, high, 1)
    mat.castShadow = mat.receiveShadow = true
    hut.add(mat)
  }
}
/** The solid a drawn block is */
const blockPart = (o: T.Mesh, deck = false) => {
  const g = (o.geometry as T.BoxGeometry).parameters
  return boxPart(o.position.x, o.position.z, g.width / 2, g.depth / 2, 0, o.rotation.y, o.position.y - g.height / 2, o.position.y + g.height / 2, deck)
}
const ash = new WeakMap<T.MeshStandardMaterial, T.MeshStandardMaterial>() // Ceniza's stone is dark
function darkened(m: T.MeshStandardMaterial) {
  let d = ash.get(m)
  if (!d) { ash.set(m, (d = m.clone())); d.color.multiplyScalar(0.55) }
  return d
}
export function cliffShape(low = false) {
  const shape = new T.IcosahedronGeometry(1, low ? 0 : 2),
    pos = shape.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      d = 0.83 + noise(x * 4 + z, y * 4 + z) * 0.31
    pos.setXYZ(i, x * d, y * d * 0.77 + 0.19, (z * 0.87 + 0.13 * y) * d)
  }
  shape.computeVertexNormals()
  const uv = shape.attributes.uv
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, (pos.getX(i) + pos.getZ(i) * 0.36) * 0.6, (pos.getY(i) + pos.getZ(i) * 0.76) * 0.67)
  return shape
}
// Batch duplicate glTF primitives by shared geometry. Matrices keep their authored local pivots.
export function batch(group: T.Group, watch: Set<T.Object3D> = new Set()) {
  const cullers: ((camera: T.Camera, frustum: T.Frustum, reduced: boolean) => void)[] = []
  const bins = new Map<T.BufferGeometry, { origin: T.Mesh; all: T.Mesh[] }>()
  group.updateMatrixWorld(true)
  group.traverse((o) => {
    if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || o.children.length) return
    const a = bins.get(o.geometry) || { origin: o, all: [] as T.Mesh[] }
    if (o.material === a.origin.material) a.all.push(o)
    bins.set(o.geometry, a)
  })
  const inverse = group.matrixWorld.clone().invert()
  // Instances that belong to a watched object (a pot, a stall), so it can be hidden or tilted later
  const owned = new Map<T.Object3D, ((edit: (m: T.Matrix4) => void) => void)[]>()
  const dirtyFlags: (() => void)[] = []
  for (const [g, { origin, all }] of bins) {
    if (all.length < 2) continue
    const mesh = new T.InstancedMesh(g, origin.material, all.length)
    mesh.castShadow = origin.castShadow
    mesh.receiveShadow = true
    all.forEach((o, k) => {
      mesh.setMatrixAt(k, new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld))
      for (let r: T.Object3D | null = o; r; r = r.parent)
        if (watch.has(r)) {
          const list = owned.get(r) ?? []
          owned.set(r, list)
          list.push((edit) => { const m = new T.Matrix4().fromArray(transforms, k * 16); edit(m); m.toArray(transforms, k * 16) })
        }
      o.removeFromParent()
    })
    group.add(mesh)
    if (!g.boundingSphere) g.computeBoundingSphere()
    const transforms = mesh.instanceMatrix.array.slice()
    const box = new T.Matrix4(),
      size = g.boundingSphere!,
      visible = all.map((_, i) => size.clone().applyMatrix4(box.fromArray(transforms, i * 16)))
    const tiny = size.radius < 1.6
    mesh.frustumCulled = false
    const flatBounds = new Float32Array(visible.length * 4)
    for (let k = 0; k < visible.length; k++) {
      const b = visible[k]
      flatBounds[k * 4] = b.center.x
      flatBounds[k * 4 + 1] = b.center.y
      flatBounds[k * 4 + 2] = b.center.z
      flatBounds[k * 4 + 3] = b.radius
    }
    const tmpSphere = new T.Sphere()
    const tmpDir = new T.Vector3()
    let lastCx = 1e9, lastCy = 1e9, lastCz = 1e9, lastDx = 0, lastDy = 0, lastDz = 0, lastLow = lowInit(), dirty = true
    function lowInit() { return false }
    dirtyFlags.push(() => { dirty = true })
    cullers.push((cam, frustum, low) => {
      const cp = cam.position
      cam.getWorldDirection(tmpDir)
      if (!dirty && low === lastLow) {
        const dx = cp.x - lastCx, dy = cp.y - lastCy, dz = cp.z - lastCz
        if (dx * dx + dy * dy + dz * dz < 0.04 && tmpDir.x * lastDx + tmpDir.y * lastDy + tmpDir.z * lastDz > 0.9995) {
          return
        }
      }
      lastCx = cp.x; lastCy = cp.y; lastCz = cp.z
      lastDx = tmpDir.x; lastDy = tmpDir.y; lastDz = tmpDir.z
      lastLow = low; dirty = false
      const maxDist = tiny ? (low ? 21 : 50) : low ? 61 : 115
      const maxD2 = maxDist * maxDist
      const dst = mesh.instanceMatrix.array as Float32Array
      let count = 0
      for (let k = 0; k < visible.length; k++) {
        const bi = k * 4
        const bx = flatBounds[bi], by = flatBounds[bi + 1], bz = flatBounds[bi + 2], br = flatBounds[bi + 3]
        const dx = bx - cp.x, dy = by - cp.y, dz = bz - cp.z
        const d2 = dx * dx + dy * dy + dz * dz
        if (d2 > maxD2) continue
        if (d2 > 90) {
          tmpSphere.center.set(bx, by, bz)
          tmpSphere.radius = br
          if (!frustum.intersectsSphere(tmpSphere)) continue
        }
        const srcOff = k * 16, dstOff = count * 16
        for (let n = 0; n < 16; n++) dst[dstOff + n] = transforms[srcOff + n]
        count++
      }
      mesh.count = count
      mesh.visible = !!count
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, count * 16)
      mesh.instanceMatrix.needsUpdate = true
    })
  }
  const cull = (cam: T.Camera, frustum: T.Frustum, low: boolean) => cullers.forEach((f) => f(cam, frustum, low))
  const edit = (o: T.Object3D, change: (m: T.Matrix4) => void) => {
    owned.get(o)?.forEach((f) => f(change))
    dirtyFlags.forEach((markDirty) => markDirty())
  }
  return Object.assign(cull, { edit })
}
// where places.ts sowed a pickup that a build has since set out of a hut: each build starts from there again, so it grows the same trees
const sown = new Map<POI, Point>()
// What the wild pyramid at t (size 1.36, turned 0.6) covers, m metres round: its terraces and its stair
const covers = (t: Point, p: Point, m: number) => {
  const c = Math.cos(0.6), s = Math.sin(0.6), x = p.x - t.x, z = p.z - t.z, u = Math.abs(x * c - z * s) / 1.36, v = (x * s + z * c) / 1.36, e = m / 1.36
  return (u < 7.82 + e && Math.abs(v) < 7.82 + e) || (u < 3.02 + e && v > 0 && v < 11.94 + e)
}
export function landscape(scene: T.Scene, a: Site, assets: Assets, clock: T.IUniform<number>, fast: boolean, wind: T.IUniform<number>, clearing?: Point, scars?: { list: number[]; mask: number[] }, wild?: readonly WildSite[]) {
  const { textures: tx, models: m, legacy } = assets,
    i = a.id,
    main = i < 8,
    capital = i === 0,
    volcano = i === 6,
    fort = i === 7
  const parent = new T.Group(),
    town = new T.Group(),
    hill = new T.Group(),
    woods = new T.Group(),
    village = new T.Group()
  parent.add(town, hill, woods)
  town.add(village)
  scene.add(parent)
  const kit = (n: string) => m.sovereign.getObjectByName(n)!,
    old = (n: string) => legacy.getObjectByName(n)!,
    rng = rand(3641 + i * 63),
    range = (x: number, y: number) => x + (y - x) * rng()
  weatherHuts(assets)
  closeDoors(assets)
  const pots = potCluster(assets) ?? old('pots'), bloom = heliconia()
  for (const [o, p] of sown) if (o.site === a.id) Object.assign(o, p)
  const barriers: Barrier[] = [],
    palms: Scatter[] = [],
    boulders: Scatter[] = [],
    leaves: Scatter[][] = [[], [], [], []]
  const cairn = new Set<Scatter>() // landmark stacks: never swapped for scans
  const stone = new T.MeshStandardMaterial({
    map: tx.limestone,
    normalMap: tx['limestone-normal'],
    roughnessMap: tx['limestone-rough'],
    normalScale: new T.Vector2(1.05, 1.05),
    roughness: 0.96,
    envMapIntensity: 0.85,
  })
  // busy() is asked tens of thousands of times a build, so the barriers are binned on 8 m squares (0.26)
  const bins = new Map<number, Barrier[]>(), bin = (n: number) => Math.floor(n / 8)
  let widest = 4 // no barrier is wider; a forest trunk grows to 1.6 after it is filed
  const file = (b: Barrier) => {
    const at = bin(b.x) * 8192 + bin(b.z), list = bins.get(at)
    widest = Math.max(widest, b.r)
    if (list) list.push(b); else bins.set(at, [b])
  }
  const rebin = () => { bins.clear(); barriers.forEach(file) }
  // k and id say what a swing hit; solid props (house, stall, fire) are too tall for any jump to clear
  const mark = (p: Point, r: number, h: number, k?: Kind, solid = false) => {
    // too tall is a height in the world, not above the ground: the mountains go past 99
    const b: Barrier = { ...p, r, h: solid ? Math.max(99, ground(p, a) + 30) : h + ground(p, a), ...(k && { k, id: barrierId(i, p.x, p.z, k) }) }
    barriers.push(b)
    file(b)
    return b
  }
  // The exact solids of what is drawn. The circles above still decide where things are scattered, so no island moves: the shapes are put on
  // at the very end, and a thing that never had a circle gets its barrier without being filed.
  const shaped: { b: Barrier; parts: () => Part[] }[] = []
  // The shapes are measured on flat ground. On a slope: a bohio's eave comes down far enough to stop a body at its lowest side (nobody walks in
  // under it and climbs up into the thatch), and the fire's stones fall off to a rim that can still be stepped onto from there
  const seated = (name: string, o: T.Object3D) => {
    const x = o.position.x, z = o.position.z, parts = shape(name, x, o.position.y, z, o.rotation.y, o.scale.x)
    if (name !== 'bohio' && name !== 'fire') return parts
    const q = parts[name === 'fire' ? 0 : 1], r = q.round + HERO.r
    let low = 999
    for (let k = 0; k < 16; k++) low = Math.min(low, ground({ x: x + Math.cos((k * Math.PI) / 8) * r, z: z + Math.sin((k * Math.PI) / 8) * r }, a))
    if (name === 'fire') q.dome = Math.max(0, Math.min(0.1, q.hi - (low + STEP - 0.02))) // no lower: the stones are drawn level
    else q.lo = Math.min(q.lo, low + HERO.tall - 0.05)
    return parts
  }
  /** Gives a placed model the shape of that name (shapes.ts); without a barrier of its own it gets one */
  const solid = (name: string, o: T.Object3D, b?: Barrier) => {
    if (!b) barriers.push((b = { x: o.position.x, z: o.position.z, r: -99, h: 99 })) // r -99: rebin() files it too, busy() must not see it
    shaped.push({ b, parts: () => seated(name, o) })
    return b
  }
  /** Gives a barrier parts made on the spot (blocks, rocks) */
  const form = (b: Barrier, ...parts: Part[]) => { shaped.push({ b, parts: () => parts }) }
  const fit = (b: Barrier, parts: Part[]) => { if (parts.length) Object.assign(b, { parts, r: around(parts, b.x, b.z), h: height(parts) }) }
  /** A thing that never had a circle and is built of blocks: it gets a barrier that is not filed */
  const stand = (p: Point, ...parts: Part[]) => {
    const b: Barrier = { x: p.x, z: p.z, r: -99, h: 99 }
    barriers.push(b)
    form(b, ...parts)
  }
  // a market stall's ridge runs along the model's x, 3.33 m up at size 1
  const ridge = (b: Barrier, o: T.Object3D) => Object.assign(b, { top: o.position.y + 3.33 * o.scale.y, yaw: o.rotation.y })
  // A palm's solid is its drawn trunk (foliage.ts palmGeometry): flared at the foot, leaning the way it is turned. A short round at the foot and
  // one along the lean between knee and shoulder, which goes on up to `top`. The barrier keeps its r: the walking circle, the swing, the birds
  const trunk = (q: Scatter, top: number): Part[] => {
    const c = Math.cos(q.yaw), s = Math.sin(q.yaw), t = (up: number) => (up / q.scale + 0.26) / 8.25
    const off = (up: number) => 1.25 * t(up) * t(up) * q.scale, wide = (up: number) => (0.268 - 0.104 * t(up) + 0.19 * Math.max(0, 1 - 6.5 * t(up)) ** 2) * q.scale
    const length = (a: number, b: number, up: number, hi: number) => {
      const mid = (off(a) + off(b)) / 2
      return boxPart(q.x + c * mid, q.z - s * mid, (off(b) - off(a)) / 2, 0, wide(up), q.yaw, -99, hi)
    }
    return [length(0, 0.6, 0.15, q.y + 0.6), length(0.6, 1.8, 0.9, top)] // 0.15: on a slope the flare below shows at the knee
  }
  // Huts that scripted fire can reach (bohio in the village, the outpost hut): scorched (1) or fallen in (2), by the id of their cell
  type Hut = { obj: T.Object3D; p: Point; y: number; rot: number; size: number; par: T.Group; bar?: Barrier }
  const huts = new Map<number, Hut>(), hillWatch = new Set<T.Object3D>()
  const palmOf = new Map<number, Scatter>(), targets = new Map<number, T.Object3D>(), watch = new Set<T.Object3D>(),
    props: { obj: T.Object3D; k: Kind; r: number; h: number; name: string }[] = []
  const prop = (obj: T.Object3D, k: Kind, r: number, h: number, name: string) => (props.push({ obj, k, r, h, name }), obj)
  /** A hut as it stands now: fallen in, it has the ruin's shape */
  const hutParts = (h: Hut) => seated((h.bar?.s ?? 0) >= 2 ? 'bohio-ruin' : 'bohio', h.obj)
  const unique = (b: Barrier, taken: Map<number, unknown>) => { while (taken.has(b.id!)) b.id! += 8 }
  const busy = (p: Point, r: number) => {
    const wide = widest + r
    for (let x = bin(p.x - wide); x <= bin(p.x + wide); x++)
      for (let z = bin(p.z - wide); z <= bin(p.z + wide); z++)
        if (bins.get(x * 8192 + z)?.some((o) => dist(p, o) < o.r + r)) return true
    return false
  }
  const put = (src: T.Object3D, u: number, v: number, rot = 0, size = 1, dy = 0, par: T.Group = village) => {
    const p = place(i, u, v)
    return install(par, src, p, bare(p, a) + dy, rot, size)
  }
  const palm = (u: number, v: number, size: number, yaw: number) => {
    const p = place(i, u, v)
    const y = bare(p, a)
    if (y < 0.18) return
    const tree: Scatter = { ...p, y, scale: size, yaw, light: range(0.79, 1.27) }
    palms.push(tree)
    tree.bar = mark(p, 0.19 * size, 6.4 * size, 'palm')
    unique(tree.bar as Barrier, palmOf)
    palmOf.set((tree.bar as Barrier).id!, tree)
  }
  const addPlant = (k: number, p: Point, y: number, scale: number) =>
    leaves[k].push({ ...p, y, yaw: rng() * tau, scale, light: range(0.74, 1.22) })
  const home = (u: number, v: number, rot: number, s = 1, small = false) => {
    const p = place(i, u, v)
    if (bare(p, a) < 0.58 || busy(p, s * 3.34) || dist(p, digSite(i)) < 6) return false
    const hb = mark(p, s * 3.04, 5.35 * s, 'hut', true)
    if (fort) {
      const h = range(5.3, 9.5),
        y = bare(p, a)
      const walls = texturedBlock(village, stone, p.x, y + h * 0.5 - 1.4, p.z, s * 6, h, s * 6)
      const roof = texturedBlock(village, stone, p.x, y + h - 1.45, p.z, s * 6.71, 0.58, s * 6.71)
      form(hb, blockPart(walls), blockPart(roof, true))
    } else {
      const hut = put(small ? m.bohio : assets.house, u, v, rot, s, small ? -0.18 : -0.03)
      if (small) {
        hb.b = true
        unique(hb, huts)
        const entry: Hut = { obj: hut, p, y: bare(p, a) - 0.18, rot, size: s, par: village, bar: hb }
        huts.set(hb.id!, entry)
        shaped.push({ b: hb, parts: () => hutParts(entry) })
        watch.add(hut)
      }
      if (!small) {
        solid('house', hut, hb)
        prop(put(pots, u + Math.sin(rot) * 3.61, v + Math.cos(rot) * 3.61, rng() * tau, 0.83), 'prop', 0.5, 0.8, 'pots')
        if (rng() < 0.48) prop(put(kit('Vessel'), u + 2.81, v + 2.4, rot, range(0.65, 1.2)), 'prop', 0.4, 0.9, 'Vessel')
      }
      if (Math.abs(u) > 28) put(m.column, u, v + 1, 0, 0.56, -2.3)
    }
    return true
  }
  if (main) {
    const t = temple(i),
      h = bare(t, a)
    solid('temple', install(hill, m.temple, t, h, Math.PI, 1))
    mark(t, 1.22, 6, 'column').parts = [] // the temple's own shape stands here: these circles only keep the scatter off
    for (const dx of [-1, 1])
      for (const dz of [-1, 1]) mark({ x: t.x + 2.82 * dx, z: t.z + 2.8 * dz }, 0.56, 6, 'column').parts = []
    const door = digSite(i)
    const dh = bare(door, a)
    solid('Lintel', install(hill, kit('Lintel'), door, dh - 0.22, Math.PI, 0.91))
    const glyph = install(hill, kit('SunRelief'), door, dh + 4.94, Math.PI, 0.96)
    glyph.position.z -= 0.91
    for (const s of [-1, 1]) {
      const p = { x: door.x + 2.32 * s, z: door.z }
      mark(p, 0.76, 6, 'column').parts = [] // the Lintel's legs
      for (const v of [-3, -9]) {
        const q = { x: door.x + s * 3.83, z: door.z + v }
        solid('WatchStone', install(hill, kit('WatchStone'), q, bare(q, a) - 0.28, Math.PI, 0.81), mark(q, 0.53, 3.5, 'column'))
      }
    }
    for (let k = 0; k < 9; k++) {
      const x = t.x + 10.6 * Math.cos((k / 8) * Math.PI),
        z = t.z + 10.6 * Math.sin((k / 8) * Math.PI)
      solid('column', install(hill, m.column, { x, z }, h - 0.17, (-k / 8) * Math.PI, 0.95), mark({ x, z }, 0.59, 4, 'column'))
    }
    solid('pier', install(village, m.pier, place(i, 0, 2.44), 0, Math.PI / 2, 1))
    const step = place(i, 0, 2.72) // the plank up from the beach, where ground() already carries
    stand(step, blockPart(texturedBlock(village, new T.MeshStandardMaterial({ map: tx.bark, roughness: 0.95 }), step.x, 0.545, step.z, 3.14, 0.49, 0.56), true))
    const f = campfire(i)
    solid('fire', install(village, m.fire, f, bare(f, a), 0, 1), mark(f, 0.55, 1.04, 'column', true)) // the stone ring
    const shop = market(i)
    const shopObj = install(village, m.stall, shop, bare(shop, a), -0.48)
    const shopBar = mark(shop, 1.11, 2.1, 'stall', true)
    solid('stall', shopObj, shopBar)
    targets.set(shopBar.id!, shopObj)
    ridge(shopBar, shopObj)
    watch.add(shopObj)
    if (!volcano) {
      const arr = [
        [-9.75, 36.5, 1.56, 1.08],
        [10.65, 37, -1.64, 1.09],
        [-12.7, 17.3, 0.98, 1.08],
        [14.5, 16.1, -0.86, 0.86],
        [-13.2, 47.3, 1.7, 0.93],
        [11.89, 49, -1.9, 1.13],
        [-25, 33, 2.28, 1.22],
        [22, 33, 3.42, 0.93],
        [-26, 18, 0.12, 1.1],
        [27.54, 15, 0.24, 0.96],
      ]
      arr.forEach(([x, z, yaw, scale], k) => home(x, z, yaw, scale, k === 3 || k === 4))
      let remaining = capital ? 28 : fort ? 19 : 7
      for (let n = 0; n < 160 && remaining > 0; n++) {
        const s = n % 2 === 0 ? -1 : 1,
          u = s * (17 + (Math.floor(n / 2) % 5) * 10 + range(-2, 2)),
          v = 37 + (Math.floor(n / 10) % 6) * 9 + range(-0.6, 1.4)
        if (home(u, v, s * (Math.PI / 2 + range(-0.33, 0.38)), range(0.79, 1.15), true)) remaining--
      }
      solid('weaver', put(old('weaver'), -9, 24, 1.67, 1.06))
      prop(put(pots, -5.43, 28, 0.41), 'prop', 0.5, 0.8, 'pots')
      prop(put(m.stall, -17, 24, 0.33, 1.1), 'stall', 1.1, 2.1, 'stall')
      prop(put(kit('Vessel'), 6.33, 23.51, -0.41, 0.72), 'prop', 0.4, 0.9, 'Vessel')
      for (const [u, v, scale, rot] of [
        [-4.73, 38, 1.43, 2.66],
        [5.56, 35.8, 1.12, -2.93],
        [8.77, 18.9, 1.32, -0.28],
        [-8.45, 15, 1.12, 2.5],
        [-11.58, 7.4, 1.51, 1.15],
        [15, 7, 1.35, 0.74],
        [-5.6, 49, 1, 2.7],
        [8.41, 48.8, 1.4, 2],
      ])
        palm(u, v, scale, rot)
      const flags = banners(tx, clock)
      for (const [k, [u, v]] of [
        [-3.15, 5.3],
        [3.11, 5.3],
        [-7.2, 39.3],
        [6.2, 41],
        [-18, 18],
        [23, 24],
      ].entries())
        solid('banner', put(flags?.[k % flags.length] ?? kit('Banner'), u, v, Math.sign(u) * 0.7, 1.34))
      for (let s = -1; s <= 1; s += 2) {
        solid('canoe', put(m.canoe, s * 12, -3, 0.61 * s, 1, -bare(place(i, s * 12, -3), a)))
        prop(put(m.stall, s * 31, 24, 0.6 * s, 1.1), 'stall', 1.1, 2.1, 'stall')
      }
    }
    if (fort) {
      for (const k of [-1, 1]) {
        for (let n = 0; n < 7; n++) {
          const p = place(i, k * (10 + 10 * n), 58),
            h = bare(p, a)
          form(mark(p, 4, 7, 'hut'), blockPart(texturedBlock(town, stone, p.x, h + 2, p.z, 9.88, 10, 4.2), true))
        }
        for (const u of [9, 36, 71]) {
          const p = place(i, k * u, 58),
            h = bare(p, a)
          const tower = [blockPart(texturedBlock(town, stone, p.x, h + 4, p.z, 8, 18, 8)), blockPart(texturedBlock(town, stone, p.x, h + 12.6, p.z, 9, 0.82, 9), true)]
          for (let v = -4; v < 4; v += 2.2)
            tower.push(blockPart(texturedBlock(town, stone, p.x + v, h + 13.41, p.z - 3.9, 0.92, 1.1, 1.01)))
          stand(p, ...tower)
        }
      }
    }
    if (i < 6) {
      for (let k = 0; k < 2; k++) {
        const p = outpost(i, k)
        solid('stall', install(hill, m.stall, p, bare(p, a), 0.56, 1.4))
        solid('pennant', install(hill, old('pennant'), p, bare(p, a), 0, 2.16))
        const q = { x: p.x + 4, z: p.z - 2 }
        const hut = install(hill, m.bohio, q, bare(q, a) - 0.5, 0.35, 0.86)
        const bar: Barrier = { ...q, r: -99, h: 99, k: 'hut', id: barrierId(i, q.x, q.z, 'hut') }, entry: Hut = { obj: hut, p: q, y: bare(q, a) - 0.5, rot: 0.35, size: 0.86, par: hill, bar }
        barriers.push(bar) // not filed: no scatter moves
        huts.set(bar.id!, entry)
        shaped.push({ b: bar, parts: () => hutParts(entry) })
        hillWatch.add(hut)
      }
    }
  }
  let pyramid: Point | undefined
  if (i === 8 || i === 9 || i === 19 || i === 24) {
    const camp = wildSites(i).flatMap(wildProps) // the same in the story, where none of it is built
    // The pyramid is climbed: of the same samples it takes a flat dry one clear of the pickups, and stands so that its stair meets the
    // ground (at the foot) and its foundation (3.47 m deep) is nowhere left hanging
    const size = 1.36, c = Math.cos(0.6), s = Math.sin(0.6), at = { x: 0, z: 0 }
    const under = (t: Point, u: number, v: number) => { at.x = t.x + size * (u * c + v * s); at.z = t.z + size * (v * c - u * s); return bare(at, a) }
    let top = { x: a.x, z: a.z }, y = bare(top, a) - 1.5, best = Infinity
    for (let k = 0; k < 400; k++) {
      const test = { x: a.x + range(-a.rx * 0.68, a.rx * 0.68), z: a.z + range(-a.rz * 0.68, a.rz * 0.68) }
      const h = bare(test, a), foot = under(test, 0, 11.6)
      let low = Math.min(h, foot), high = h
      for (let n = 0; n < 9; n++) {
        const g = under(test, ((n % 3) - 1) * 7.82, (Math.floor(n / 3) - 1) * 7.82)
        low = Math.min(low, g)
        high = Math.max(high, g)
      }
      const score = high - low - 0.1 * h + (h < 1.5 ? 1000 : 0) + (markers.some((o) => o.site === i && dist(o, test) < 18) ? 100 : 0) + (camp.some((o) => covers(test, o, 3)) ? 500 : 0)
      if (score < best) { best = score; top = test; y = Math.min(foot - 0.15, low + 3.3) }
    }
    solid('temple', install(hill, m.temple, top, y, 0.6, size))
    const foot = stairFoot(top, y, 0.6, size, (p) => bare(p, a), stone)
    if (foot) { hill.add(foot.mesh); barriers.push(foot.barrier) }
    pyramid = top
  }
  if (i < 26) {
    for (let k = 0; k < (volcano ? 75 : main ? 547 : 63); k++) {
      const theta = rng() * tau,
        rr = range(0.72, 1.013),
        u = Math.sin(theta) * a.rx * rr,
        v = a.rz + Math.cos(theta) * a.rz * rr,
        p = place(i, u, v)
      if (
        busy(p, 1.87) ||
        Math.abs(u) < 6 ||
        (main && v < 60 && Math.abs(u) < 22) ||
        road(a, u, v - a.rz) < 3 ||
        bare(p, a) > 24
      )
        continue
      palm(u, v, range(0.58, 1.42), tau * rng())
    }
    for (let k = 0; k < (main ? 11400 : 1300); k++) {
      const x = range(-a.rx * 1.12, a.rx * 1.12),
        z = range(-a.rz * 1.12, a.rz * 1.12),
        p = { x: a.x + x, z: a.z + z },
        h = bare(p, a),
        v = z + a.rz
      if (
        h < 1.44 ||
        (v < 50 && Math.abs(x) < 42) ||
        (main && road(a, x, z) < 5) ||
        (main && dist(p, temple(i)) < 14) ||
        (volcano && h > 50) ||
        busy(p, 0.86)
      )
        continue
      let size = range(3.7, 11.6) * (i === 2 ? 1.36 : 1)
      if (v < 75) size *= 0.78
      addPlant(0, p, h - size * 0.161, size)
    }
    for (let k = 0; k < (main ? 8300 : 1100); k++) {
      const local = k < 3700 && main,
        x = range(-1, 1) * (local ? 64 : a.rx),
        z = local ? range(6, 84) - a.rz : range(-a.rz, a.rz),
        p = { x: a.x + x, z: a.z + z },
        h = bare(p, a)
      if (
        h < 1.17 ||
        (main && road(a, x, z) < 1.1 + rng() * 1.56) ||
        (volcano && h > 50) ||
        (main && dist(p, temple(i)) < 10) ||
        busy(p, 0.21)
      )
        continue
      const type = rng() < 0.34 ? 2 : rng() > 0.78 ? 1 : 3,
        s = range(0.39, 1.16) * [1, 1.84, 0.99, 0.69][type]
      addPlant(type, p, h - 0.063, s)
    }
  }
  for (let k = 0; k < (main ? 2850 : 470); k++) {
    const x = range(-a.rx * 1.13, a.rx * 1.13),
      z = range(-a.rz * 1.13, a.rz * 1.13),
      p = { x: a.x + x, z: a.z + z },
      h = bare(p, a)
    if (h < -2.5 || (main && dist(p, temple(i)) < 14)) continue
    const v = z + a.rz
    let size = rng() ** 3 * (volcano ? 5.1 : 3.9) + 0.17
    if (road(a, x, z) < 2.1 || (main && v < 64 && Math.abs(x) < 28)) size *= 0.086
    if (size > 0.31 && busy(p, 0.43)) continue
    boulders.push({ ...p, y: h - size * 0.28, yaw: tau * rng(), scale: size, light: range(0.72, 1.11) })
    if (size > 2.2) mark(p, size * 0.69, size * 0.43, 'boulder')
  }
  for (const { obj, k, r, h, name } of props) {
    const b = mark({ x: obj.position.x, z: obj.position.z }, r, h, k, k === 'stall')
    solid(name, obj, b)
    unique(b, targets)
    targets.set(b.id!, obj)
    watch.add(obj)
    if (k === 'stall') ridge(b, obj)
  }
  if (clearing) {
    const keep = (points: Scatter[]) => { let n = 0; for (const point of points) if (dist(point, clearing) > 21) points[n++] = point; points.length = n }
    keep(palms); keep(boulders); leaves.forEach(keep)
    for (let k=barriers.length-1;k>=0;k--) if (dist(barriers[k], clearing) < 19) barriers.splice(k,1)
  }
  if (pyramid) { // no palm grows through the stone
    let n = 0
    for (const q of palms) if (!covers(pyramid, q, 1)) palms[n++] = q
    palms.length = n
    for (let k = barriers.length - 1; k >= 0; k--) if (barriers[k].k === 'palm' && covers(pyramid, barriers[k], 1)) barriers.splice(k, 1)
  }
  // Free roam (0.20): every site is a clearing with its own props (wild-scenery.ts). Trees, palms, bananas and boulders give way,
  // ferns only near the middle. The story's islands are built without `wild` and stay as they were.
  const camps: { at: Point; g: T.Group; clutter: T.Object3D[] }[] = []
  if (wild?.length) {
    const source = (n: string) => (n === 'bohio' ? m.bohio : n === 'fire' ? m.fire : n === 'pots' ? pots : assets.frontier?.getObjectByName(n))
    // pad: a boulder is metres wide, so one that only stands near a clearing still lies in it
    const cuts = wild.flatMap(wildCuts), inside = (p: Point, part = 1, pad = 0) => cuts.some((c) => dist(p, c) < c.r * part + pad)
    const keep = (points: Scatter[], part = 1, pad = 0) => { let n = 0; for (const point of points) if (!inside(point, part, pad)) points[n++] = point; points.length = n }
    keep(palms); keep(boulders, 1, 5); keep(leaves[0]); keep(leaves[1]); keep(leaves[2], 0.7)
    for (let k = barriers.length - 1; k >= 0; k--) if (barriers[k].k === 'palm' ? inside(barriers[k]) : barriers[k].k === 'boulder' && inside(barriers[k], 1, 5)) barriers.splice(k, 1)
    for (const w of wild) {
      const g = new T.Group()
      for (const o of wildProps(w)) {
        const src = source(o.name)
        if (!src) continue
        install(g, src, o, bare(o, a) - (o.name === 'bohio' ? 0.18 : 0), o.yaw, o.size)
        const bars = o.bars.map((b) => mark(b, b.r, 0, undefined, true)) // where things are scattered; a prop with a shape is solid as drawn instead
        if (shape(o.name, 0, 0, 0, 0, 1).length) { solid(o.name, g.children[g.children.length - 1]).r = -99; for (const b of bars) { b.parts = []; b.h = -99 } } // r -99: rebin() files it too, busy() must not see it
      }
      if (!g.children.length) continue
      const small = new T.Group() // the crates and stakes go at their own range, so they merge apart
      const crates = g.children.filter((o) => /^(Supplies|Strongbox|Stakes)$/.test(o.name))
      if (crates.length) small.add(...crates)
      mergeStill(small)
      mergeStill(g)
      parent.add(g.add(small))
      camps.push({ at: w, g, clutter: [small] })
    }
  }
  // 0.26 Paths and landmarks (flora-trails.ts): what grows on them gives way, then the landmark's rocks, dead tree or flowers go in
  const dead: Scatter[] = [], spots = scanSpots(), scans = fast ? undefined : assets.scans
  // 0.28 The way to the temple (temple-approach.ts): what stands on it gives way first
  const way = main ? approachCuts(i) : [], onWay = (p: Point, pad = 0) => way.some((c) => dist(p, c) < c.r + pad)
  if (main) {
    const keep = (points: Scatter[], pad: number) => { let n = 0; for (const q of points) if (!onWay(q, pad)) points[n++] = q; points.length = n }
    keep(palms, 1); keep(boulders, 1.5); keep(leaves[0], 0); keep(leaves[1], 0)
    for (const list of leaves) { let n = 0; for (const q of list) if (!onPaving(i, q)) list[n++] = q; list.length = n }
    for (let k = barriers.length - 1; k >= 0; k--) if ((barriers[k].k === 'palm' || barriers[k].k === 'boulder') && onWay(barriers[k], 1)) barriers.splice(k, 1)
    rebin()
  }
  // the field guide's iguana basks in the open: undergrowth round its spot would hide it from the camera
  const lizard = markers.find((o) => o.site === i && o.name === 'Iguana')
  if (lizard) for (let k = 1; k < 4; k++) { let n = 0; for (const q of leaves[k]) if (dist(q, lizard) > 4.5) leaves[k][n++] = q; leaves[k].length = n }
  const approach = main ? templeApproach(hill, parent, a, { assets, stone, y: (p) => bare(p, a), busy, mark, scans: scans && spots }) : null
  if (i < 26) {
    const shut = (p: Point, part: number, path: number) => trailAt(a, p.x, p.z) < path || atLandmark(a, p, part)
    const keep = (points: Scatter[], part: number, path: (p: Scatter) => number) => { let n = 0; for (const q of points) if (!shut(q, part, path(q))) points[n++] = q; points.length = n }
    keep(palms, 1, () => 2.5); keep(boulders, 1, (q) => q.scale * 0.69 + 1.2); keep(leaves[0], 1, () => 3)
    for (let k = 1; k < 4; k++) keep(leaves[k], 0.6, () => 1.5)
    for (let k = barriers.length - 1; k >= 0; k--) {
      const b = barriers[k]
      if ((b.k === 'palm' && shut(b, 1, 2.5)) || (b.k === 'boulder' && shut(b, 1, b.r + 1.2))) barriers.splice(k, 1)
    }
    rebin()
    for (const l of landmarks(a)) {
      if ((clearing && dist(l, clearing) < 24) || busy(l, 1.2)) continue
      for (const q of l.rocks) {
        const rock = { x: q.x, z: q.z, y: bare(q, a) + q.lift, yaw: (q.size * 37) % tau, scale: q.size, light: 1.16 }
        boulders.push(rock)
        if (l.kind === 'stones') cairn.add(rock) // its stack lifts fit round blobs: flat scans leave sky between them
        if (q.size > 1.2 && q.lift < 0) mark(q, q.size * 0.69, q.size * (l.kind === 'stones' ? 1.8 : 0.43), 'boulder')
      }
      if (l.trunk) {
        const q: Scatter = { x: l.x, z: l.z, y: bare(l, a) - 0.2, yaw: l.trunk * 4, scale: l.trunk, light: 1.7 }
        const b = Object.assign(mark(l, 0.25 * l.trunk, 0, undefined, true), { tree: true })
        // no dead tree in the stone of the wild pyramid; its circle stays filed for the scatter and stops nobody
        if (pyramid && covers(pyramid, l, 1)) Object.assign(b, { parts: [], h: -99 })
        else {
          dead.push(q)
          Object.assign(b, { parts: trunk(q, q.y + 8 * q.scale) })
          spots.root_cluster_01.push({ x: l.x, z: l.z, y: bare(l, a) - 0.12, yaw: l.trunk * 2, scale: l.trunk * 1.25, light: 1.1, reach: 72 })
        }
      }
      for (const q of l.flowers) install(hill, heliconia(), q, bare(q, a), q.yaw, q.size)
    }
  }
  // 0.28 Cliffs, driftwood, logs and roots, off every road, path, site, marker and the village
  if (scans && i < 26) wildScans(a, spots, { bare, mark, free: (p, r, clear) =>
    road(a, p.x - a.x, p.z - a.z) >= clear && !(main && p.z - a.z + a.rz < 70 && Math.abs(p.x - a.x) < 48) &&
    !busy(p, r) && !onWay(p, r) && !atLandmark(a, p) && !(clearing && dist(p, clearing) < 24) &&
    [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([x, z]) => trailAt(a, p.x + x * clear * 0.7, p.z + z * clear * 0.7) > clear * 0.3) &&
    !wild?.some((w) => dist(p, w) < w.r + clear) && !markers.some((o) => o.site === i && dist(p, o) < clear) })
  // The forest (0.20): a real tree stands at every tree plate that keeps `gap` from the last one, off the paths and the map's points.
  // Chosen after the scatter with no rng draw, so nothing above moves. Its circle is 0 until the model is in (flora-runtime sets it).
  const forest: Scatter[] = []
  if (i < 26) {
    const gap = fast ? 11.6 : 7.9, grid = new Map<number, Scatter[]>(), cell = (v: number) => Math.floor(v / gap)
    const spots = new Map<number, Point[]>(), bin = (p: Point) => Math.floor(p.x / 6) * 8192 + Math.floor(p.z / 6)
    for (const o of markers) if (o.site === i) spots.get(bin(o))?.push(o) ?? spots.set(bin(o), [o])
    // The plates are a quarter as close together on the wider island (0.26), too few to seed the forest: more places are tried, from a
    // stream of their own so nothing placed above moves
    const more: Scatter[] = [], seed = rand(5119 + i * 89), grounds = [...(wild?.flatMap(wildCuts) ?? []), ...way]
    for (let k = 0; k < (main ? 11400 : 1300); k++) {
      const x = (seed() * 2 - 1) * a.rx * 1.12, z = (seed() * 2 - 1) * a.rz * 1.12, p = { x: a.x + x, z: a.z + z }, h = bare(p, a)
      if (h < 1.44 || (z + a.rz < 50 && Math.abs(x) < 42) || (volcano && h > 50) || (main && dist(p, temple(i)) < 14) || trailAt(a, p.x, p.z) < 3 || atLandmark(a, p) || (clearing && dist(p, clearing) < 21) || grounds.some((c) => dist(p, c) < c.r)) continue
      more.push({ ...p, y: h, yaw: seed() * tau, scale: 1, light: 0.74 + seed() * 0.48 })
    }
    for (const p of [...leaves[0], ...more]) {
      const cx = cell(p.x), cz = cell(p.z)
      let free = !(pyramid && covers(pyramid, p, 1.6)) && !busy(p, 1.6) && road(a, p.x - a.x, p.z - a.z) > 7.5 && ![-8193, -8192, -8191, -1, 0, 1, 8191, 8192, 8193].some((d) => spots.get(bin(p) + d)?.some((o) => dist(o, p) < 6))
      for (let dx = -1; free && dx <= 1; dx++) for (let dz = -1; free && dz <= 1; dz++) if (grid.get((cx + dx) * 8192 + cz + dz)?.some((o) => dist(o, p) < gap)) free = false
      if (!free) continue
      const tree: Scatter = { x: p.x, z: p.z, y: bare(p, a), yaw: p.yaw, scale: 1, light: p.light }
      tree.bar = Object.assign(mark(p, 0, 0, undefined, true), { tree: true })
      forest.push(tree)
      const key = cx * 8192 + cz, at = grid.get(key)
      if (at) at.push(tree); else grid.set(key, [tree])
    }
  }
  const under = { value: 6.5 } // a banana between the lens and the hero thins out from this far
  const plateNear = { value: 1.58 } // tree plates fade this near the lens: raised once the forest trees stand
  // Saved damage is applied before the groves exist. The native trees keep the full lists, so their picks do not move.
  const allTrees = palms.slice(), allUnder = leaves.flat(), built: ScarEvent[] = []
  const saved = states(scars?.list), cuts = cutKeys(scars?.mask), felled = new Set<Scatter>(), lopped: Scatter[] = []
  for (let n = barriers.length - 1; n >= 0; n--) {
    const b = barriers[n], s = b.id == null ? 0 : saved.get(b.id) ?? 0
    if (!s) continue
    const ev: ScarEvent = { island: i, id: b.id!, k: b.k!, state: Math.min(s, 2), x: b.x, z: b.z, y: ground(b, a), size: b.r }
    const obj = targets.get(b.id!)
    if (b.k === 'palm' && palmOf.has(b.id!)) {
      b.s = ev.state
      if (s >= 2) { felled.add(palmOf.get(b.id!)!); b.r = 0.25; b.h = ground(b, a) + 0.6 } else lopped.push(palmOf.get(b.id!)!)
    } else if (b.k === 'prop' && s >= 2 && obj) { obj.removeFromParent(); watch.delete(obj); barriers.splice(n, 1) }
    else if (b.k === 'stall' && obj) { b.s = ev.state = 1; obj.rotation.x += 0.07 }
    else continue
    built.push(ev)
  }
  // A burnt hut: the intact one goes (an instance edit once drawn), a charred copy or the ruin takes its place
  const soot = new Map<T.Material, T.Material>(), sooty = (mat: T.Material) => {
    let c = soot.get(mat)
    if (!c) { c = mat.clone(); (c as T.MeshStandardMaterial).color.multiplyScalar(0.3); soot.set(mat, c) } // one charred copy per source material
    return c
  }
  const burnt = (id: number, h: Hut, state: number, live: boolean) => {
    if (live) (h.par === hill ? cullHill : cullTown).edit(h.obj, (m) => m.scale(none))
    h.obj.removeFromParent()
    const ruin = state >= 2
    h.obj = install(h.par, ruin ? m['bohio-ruin'] : m.bohio, h.p, h.y, ruin ? h.rot + ((id * 0.618) % 1) * tau : h.rot, h.size)
    if (!ruin) h.obj.traverse((o) => { if (o instanceof T.Mesh) o.material = sooty(o.material) })
    if (!live) (h.par === hill ? hillWatch : watch).add(h.obj) // a later fire must be able to take it away: never merged
    if (!h.bar) return
    h.bar.s = state
    if (ruin) h.bar.r *= 0.75 // the size of the scar, until the shapes are put on
    if (live) fit(h.bar, hutParts(h)) // at build the pass below does it
  }
  for (const [id, h] of huts) {
    const s = Math.min(saved.get(id) ?? 0, 2)
    if (!s) continue
    built.push({ island: i, id, k: 'hut', state: s, x: h.p.x, z: h.p.z, y: ground(h.p, a), size: h.bar?.r ?? 3 })
    burnt(id, h, s, false)
  }
  if (felled.size) { let n = 0; for (const p of palms) if (!felled.has(p)) palms[n++] = p; palms.length = n }
  if (cuts.size) for (let k = 1; k < 4; k++) { let n = 0; for (const p of leaves[k]) if (!cuts.has(subKey(i, p.x, p.z))) leaves[k][n++] = p; leaves[k].length = n }
  // which understory plant sits in which 1 m sub-cell (a swing finds them here)
  const cells = new Map<number, [number, number][]>() // [grove, instance index]: a cut is O(1), no indexOf over 11k plants
  for (let k = 1; k < 4; k++) leaves[k].forEach((p, n) => { const key = subKey(i, p.x, p.z), at = cells.get(key); if (at) at.push([k, n]); else cells.set(key, [[k, n]]) })
  const plants = new Set(cells.keys())
  const bark = new T.MeshStandardMaterial({
    map: tx.bark,
    normalMap: tx.barkNormal,
    roughnessMap: tx['palm-bark-rough'],
    normalScale: new T.Vector2(1.15, 1.15),
    roughness: 0.95,
    envMapIntensity: 0.72,
    color: 0xe6d6ba,
    vertexColors: true,
  })
  const bareRock = weatheredStone(tx.rock, tx['rock-normal'], tx['rock-rough'], tx['cloud-noise'], volcano ? 0x676465 : 0xc3b79d, 0.37, fast)
  const rock = volcano ? bareRock : dressStone(bareRock, 0)
  const plates = [tx.tree, tx.banana, tx.fern, tx.grassTuft]
  const shapes = [1.21, 1.23, 1.47, 1.12].map(sprays), stoneShape = cliffShape(fast)
  // grass parts for the hero and is cut by melee; ferns and bananas bend on desktop
  const greens = plates.map((map, n) => canopy(map, clock, [0.074, 0.068, 0.05, 0.074][n], n === 3 ? 2 : fast ? 0 : 1, n ? (n === 1 ? under : undefined) : plateNear))
  const trunks = grove(woods, palmGeometry(false), bark, [...palms, ...dead], true), // the dead trees are trunks no frond ever grew back on
    crowns = grove(woods, palmGeometry(true), canopy(tx.frond, clock, 0.19), palms, true),
    leafGroves = leaves.map((all, n) => grove(woods, shapes[n], greens[n], all, n <= 1))
  // 0.28 big boulders are scanned stone (same place and circle); small ones and cairns stay blobs. A scan is boxy, so it
  // is drawn at 0.75 to stay near its circle instead of hanging over the walker beside it
  const blobs = scans ? boulders.filter((q) => q.scale < 1.6 || cairn.has(q) || !spots[boulderScan(q, volcano)].push({ ...q, scale: q.scale * 0.75, reach: 72 })) : boulders
  const draw = [trunks, crowns, grove(woods, stoneShape, rock, blobs, !fast), ...leafGroves]
  const scanDraw = scans ? SCANS.map((n) => grove(woods, scans[n].geometry, volcano ? darkened(scans[n].material) : scans[n].material, spots[n], n.startsWith('rock_face') || n === 'namaqualand_boulder_02')) : []
  for (const p of lopped) crowns.hide(palms.indexOf(p)) // fronds down, trunk stands
  // Stumps and felled logs: one small mesh per island, 256 (64 on phones), oldest replaced first
  const cap = fast ? 64 : 256, timber = new T.Object3D()
  const barkSide = new T.MeshStandardMaterial({ map: tx.bark, color: 0xc9b08a, roughness: 0.95 }),
    cutTop = new T.MeshStandardMaterial({ color: 0xd9b887, roughness: 0.9 })
  const wood = new T.InstancedMesh(new T.CylinderGeometry(0.85, 1, 1, 10), [barkSide, cutTop, barkSide], cap)
  wood.count = 0
  wood.castShadow = wood.receiveShadow = !fast
  wood.frustumCulled = false
  woods.add(wood)
  let cuttings = 0
  const lay = (x: number, y: number, z: number, r: number, len: number, yaw: number, lean: number) => {
    timber.position.set(x, y, z)
    timber.rotation.set(lean, yaw, 0, 'YXZ') // lean: from upright towards yaw
    timber.scale.set(r, len, r)
    timber.updateMatrix()
    wood.setMatrixAt(cuttings++ % cap, timber.matrix)
    wood.count = Math.min(cap, cuttings)
    wood.instanceMatrix.needsUpdate = true
  }
  // 0.32 A felled palm lies along the ground, the way the blow went (its own yaw after a reload: saves hold no direction). Where a hut, a
  // rock or anything else that stands is in the way, the nearest free way round. The log is a low solid: stepped over, never walked through
  const fell = (p: Scatter, blow = p.yaw) => {
    const r = 0.2 * p.scale, len = 3.1 * p.scale
    lay(p.x, p.y + 0.27, p.z, r, 0.55, 0, 0)
    const stands = barriers.filter((b) => !b.tree && dist(b, p) < b.r + len + 1.5 && dist(b, p) > 0.3 && b.h > bare(b, a) + 0.4)
    const taken = (x: number, z: number) => stands.some((b) => (b.parts ? b.parts.some((o) => partGap(o, x, z) < r) : Math.hypot(b.x - x, b.z - z) < b.r + r))
    let yaw = blow, run = -1
    for (let k = 0; k < 16 && run < len; k++) {
      const turn = blow + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8)
      let free = 0
      while (free < len && !taken(p.x + Math.sin(turn) * (0.5 + free), p.z - Math.cos(turn) * (0.5 + free))) free += 0.25
      if (free > run) { run = free; yaw = turn }
    }
    const d = { x: Math.sin(yaw), z: -Math.cos(yaw) }, at = (s: number) => ({ x: p.x + d.x * (0.5 + s), z: p.z + d.z * (0.5 + s) })
    const y0 = bare(at(0), a), slope = (bare(at(len), a) - y0) / len
    let lift = 0 // it rests on the highest ground under it
    for (let s = 0; s < len; s += len / 8) lift = Math.max(lift, bare(at(s), a) - y0 - slope * s)
    const mid = at(len / 2), turn = Math.atan2(d.x, d.z), y = y0 + lift + (slope * len) / 2 + r * 0.8
    lay(mid.x, y, mid.z, r * 0.85, len * Math.hypot(1, slope), turn, Math.PI / 2 - Math.atan2(slope, 1))
    for (let n = 0; n < 3; n++) { // three short lengths: what only reads circles keeps close to the log
      const c = at((len * (n + 0.5)) / 3), round = r * 0.85, side = round + 0.34, end = len / 6 + 0.34 // 0.34: where a body first meets it
      const lie = (bare(at((len * (n + 1)) / 3), a) - bare(at((len * n) / 3), a)) / (len / 3) // each length follows the ground under it
      let top = y + slope * len * ((n + 0.5) / 3 - 0.5) + round
      // never more than a step over the feet of whoever meets it, from either side or end: the lowest ground round it says how high it may be
      for (let v = -2; v <= 2; v++)
        for (let u = -1; u <= 1; u++) {
          const s = (v * end) / 2, p = { x: c.x + d.x * s + d.z * u * side, z: c.z + d.z * s - d.x * u * side }
          top = Math.min(top, bare(p, a) + 0.41 - lie * Math.max(-len / 6, Math.min(len / 6, s)))
        }
      const log = boxPart(c.x, c.z, 0, Math.max(0, len / 6 - round), round, turn, top - 1.5, top, true)
      log.tilt = lie
      barriers.push({ x: c.x, z: c.z, r: len / 6 + r, h: top + Math.abs(lie) * (len / 6), parts: [log] })
    }
  }
  if (main)
    for (let k = 0; k < (fast ? 16 : 49); k++) {
      const u = (rng() < 0.5 ? -1 : 1) * range(3.2, 16),
        v = range(8, 57)
      if (road(a, u, v - a.rz) > 1.94) put(bloom, u, v, tau * rng(), range(0.65, 1.49))
    }
  const regionalPlants = nativeGrove(woods, a, allTrees, allUnder, clock, wind, fast, { spots: forest, plateNear, bark: tx.bark })
  const fallen = [...felled]
  if (fallen.length) regionalPlants.hideWhere((t) => fallen.some((f) => Math.hypot(t.x - f.x, t.z - f.z) < 0.4))
  if (lopped.length) regionalPlants.hideWhere((t) => t.crown && lopped.some((f) => Math.hypot(t.x - f.x, t.z - f.z) < 0.4))
  if (cuts.size) regionalPlants.hideWhere((t) => cuts.has(subKey(i, t.x, t.z)))
  // 0.26 What the bigger island is short of, round the hero only (flora-fill.ts). Tries a square metre = the first map's less those above
  const short = main ? 3 : i < 26 ? 1.56 : 0
  const tries = (n: number, span: number) => (short * n) / (span * a.rx * a.rz)
  const clear = [...(wild?.flatMap(wildCuts) ?? []), ...way]
  const shut = (p: Point, r: number, part: number, path: number) =>
    busy(p, r) || (main && onPaving(i, p)) || trailAt(a, p.x, p.z) < path || atLandmark(a, p, part) || (!!clearing && dist(p, clearing) < 21) || clear.some((c) => dist(p, c) < c.r * part)
  const outside = (p: Point, over: number) => Math.abs(p.x - a.x) > a.rx * over || Math.abs(p.z - a.z) > a.rz * over
  const at = (p: Point, y: number, scale: number, r: () => number): Scatter => ({ x: p.x, z: p.z, y, yaw: r() * tau, scale, light: 0.74 + r() * 0.48 })
  const tuft = (size: number) => (p: Point, r: () => number) => {
    const h = bare(p, a), key = subKey(i, p.x, p.z)
    if (outside(p, 1) || h < 1.17 || (main && (road(a, p.x - a.x, p.z - a.z) < 1.1 + r() * 1.56 || dist(p, temple(i)) < 10)) || (volcano && h > 50) || shut(p, 0.21, 0.6, 1.5)) return null
    const s = at(p, h - 0.063, (0.39 + r() * 0.77) * size, r) // drawn even when cut, or the rest of the cell would move
    if (cuts.has(key)) return null
    plants.add(key)
    return s
  }
  // The stones of the fill are chosen here for the whole island, with the same draws a cell makes when it is filled: only so can they have barriers
  const lying = new Map<string, Scatter>(), pebbles: FillKind = {
    geometry: stoneShape, material: rock, per: tries(main ? 2850 : 470, 5.11), reach: 72, plant: (p, r) => {
      const h = bare(p, a), x = p.x - a.x, v = p.z - a.z + a.rz
      let size = r() ** 3 * (volcano ? 1.3 : 0.93) + 0.17
      if (outside(p, 1.13) || h < -2.5 || (main && dist(p, temple(i)) < 14)) return null
      if (road(a, x, p.z - a.z) < 2.1 || (main && v < 64 && Math.abs(x) < 28)) size *= 0.086
      if (size > 0.31 && shut(p, 0.43, 1, 1.2)) return null
      const q = at(p, h - size * 0.28, size, r)
      lying.set(`${p.x},${p.z}`, q)
      return q
    },
  }
  if (short) {
    for (const tree of forest) tree.bar!.r = 1 // the trunks are not in yet: no stone in their place
    const all = floraFill(new T.Group(), a, [pebbles], 1e9)
    all.update(new T.Frustum(), a, ((a.rx + a.rz) * 1.2) / pebbles.reach)
    all.dispose()
    for (const tree of forest) tree.bar!.r = 0
  }
  const fill = short ? floraFill(woods, a, [
    { ...pebbles, plant: (p, r) => {
      const q = lying.get(`${p.x},${p.z}`)
      for (let n = q ? 3 : 1; n--;) r() // the draws the choice took
      return q ?? null
    } },
    { geometry: shapes[0], material: greens[0], per: tries(main ? 11400 : 1300, 5.02), reach: 130, plant: (p, r) => {
      const h = bare(p, a), x = p.x - a.x, v = p.z - a.z + a.rz
      if (outside(p, 1.12) || h < 1.44 || (v < 50 && Math.abs(x) < 42) || (main && (road(a, x, p.z - a.z) < 5 || dist(p, temple(i)) < 14)) || (volcano && h > 50) || shut(p, 0.86, 1, 3)) return null
      const size = (3.7 + r() * 7.9) * (i === 2 ? 1.36 : 1) * (v < 75 ? 0.78 : 1)
      return at(p, h - size * 0.161, size, r)
    } },
    { geometry: shapes[1], material: greens[1], per: tries(main ? 4600 : 1100, 4) * 0.145, reach: 54, plant: tuft(1.84) },
    { geometry: shapes[2], material: greens[2], per: tries(main ? 4600 : 1100, 4) * 0.34, reach: 42, plant: tuft(0.99) },
    { geometry: shapes[3], material: greens[3], per: tries(main ? 4600 : 1100, 4) * 0.515, reach: 31, plant: tuft(0.69) },
  ]) : null
  // Every stone is solid as it is drawn, in the form of its model. The circles of the big ones decided the scatter; the others get a barrier only now.
  // What stands lower than a hand is left to the ground
  const rounds = new Map(barriers.map((b) => [`${b.x},${b.z}`, b]))
  const strew = (name: string, all: Iterable<Scatter>) => {
    const form = stoneForm(name), wide = stoneWide(name)
    for (const q of all) {
      if (q.y + form.hi * q.scale < bare(q, a) + 0.2) continue
      const part = stonePart(form, q.x, q.y, q.z, q.yaw, q.scale), b = { r: wide * q.scale, h: part.hi, parts: [part] }, round = rounds.get(`${q.x},${q.z}`)
      part.lo = q.y + form.lo * q.scale // a stone that juts out of a slope is open below
      if (round) Object.assign(round, b)
      else barriers.push({ x: q.x, z: q.z, ...b })
    }
  }
  strew(fast ? 'blobLow' : 'blob', blobs)
  strew(fast ? 'blobLow' : 'blob', lying.values())
  for (const n of SCANS) if (/rock|boulder/.test(n)) strew(n, spots[n])
  // Dead wood is solid as drawn (phones draw none): a thick log, a stump and a tangle of roots in the form of their scans, shared by all of a
  // kind; driftwood as three short lengths. The circles that decided the scatter stay filed with their r and stop nobody; the solid has a barrier
  // of its own, not filed, with the circle round it. Low parts are walked over
  if (scans) {
    const add = (p: Point, o: Part) => barriers.push({ x: p.x, z: p.z, r: around([o], p.x, p.z), h: o.hi, parts: [o] })
    const wood = (name: string, q: Scatter) => {
      const form = woodForm(name), o = stonePart(form, q.x, q.y, q.z, q.yaw, q.scale)
      o.lo = q.y + form.lo * q.scale
      barriers.push({ x: q.x, z: q.z, r: woodWide(name) * q.scale, h: o.hi, parts: [o] })
    }
    const empty = (p: Point) => Object.assign(rounds.get(`${p.x},${p.z}`)!, { parts: [], h: -99 })
    for (const q of spots.root_cluster_01) wood('root_cluster_01', q) // never had a circle
    for (const q of spots.tree_stump_01) { empty(q); wood('tree_stump_01', q) }
    for (const q of spots.dead_tree_trunk_02) { logEnds(q, q.scale, q.yaw).forEach(empty); wood('dead_tree_trunk_02', q) }
    for (const q of spots.dead_tree_trunk) // the end lengths reach the ends of the log, which stand clear of the ground on a slope
      logEnds(q, q.scale, q.yaw).forEach((p, n) => {
        empty(p)
        add(p, boxPart(p.x, p.z, q.scale * (n === 1 ? 0.24 : 0.36), 0, q.scale * 0.09, q.yaw, q.y - 0.05 * q.scale, q.y + 0.1 * q.scale, true))
      })
  }
  for (let k = barriers.length - 1; k >= 0; k--) if (barriers[k].k === 'boulder' && !barriers[k].parts) barriers.splice(k, 1) // its stone gave way to a path
  for (const { b, parts } of shaped) fit(b, parts())
  for (const p of palms) { const b = p.bar as Barrier; if (b.s !== 2) b.parts = trunk(p, b.h) }
  // A pickup shut in under a bohio's eave or inside a wall (nowhere to stand within 2.3 m, and it is taken from 2.5) is set out onto the nearest free ground
  const close: Part[] = []
  for (const o of markers) {
    if (o.site !== i || o.kind !== 'loot') continue
    close.length = 0
    for (const b of barriers) if (b.parts && dist(b, o) < b.r + 7) for (const q of b.parts) close.push(q)
    const spot = (from: number, to: number) => {
      for (let r = from; r <= to; r += 0.1)
        for (let k = 0; k < 32; k++) {
          const p = { x: o.x + Math.cos((k * Math.PI) / 16) * r, z: o.z + Math.sin((k * Math.PI) / 16) * r }
          if (deepest(close, p.x, p.z, bare(p, a), HERO) <= 0.01) return p
        }
    }
    if (spot(0, 2.3)) continue
    const out = spot(2.4, 7)
    if (out) { sown.set(o, { x: o.x, z: o.z }); Object.assign(o, out) }
  }
  for (const p of felled) fell(p) // saved logs, once the huts and rocks they keep clear of are solid
  const cullTown = batch(village, watch),
    cullHill = batch(hill, hillWatch)
  // what the instances left single (0.31): fort walls and the like. Nothing watched, so hits and scars work as before
  mergeStill(town, watch, 32)
  mergeStill(hill, new Set([...watch, ...hillWatch]), 32)
  parent.updateMatrixWorld(true)
  const f = new T.Frustum(),
    m4 = new T.Matrix4()
  let last = -3
  const tilt = (o: T.Object3D) => {
    const at = new T.Matrix4().makeTranslation(o.position.x, o.position.y, o.position.z)
    return at.multiply(new T.Matrix4().makeRotationX(0.12)).multiply(new T.Matrix4().makeTranslation(-o.position.x, -o.position.y, -o.position.z))
  }
  const none = new T.Vector3(0, 0, 0)
  return {
    barriers,
    built, // saved scars drawn at build: the engine scatters their rubble
    plants, // understory sub-cells still holding a plant
    // A hit made this session: the same edit a reload would have made at build
    apply(ev: ScarEvent) {
      changes.n++
      if (ev.k === 'cut') {
        const keys = new Set(ev.cut)
        for (const key of keys) {
          for (const [k, n] of cells.get(key) ?? []) leafGroves[k].hide(n)
          cells.delete(key)
          cuts.add(key)
        }
        fill?.forget([-4, 4].flatMap((x) => [-4, 4].map((z) => ({ x: ev.x + x, z: ev.z + z }))))
        regionalPlants.hideWhere((t) => keys.has(subKey(i, t.x, t.z)))
      } else if (ev.k === 'palm') {
        const p = palmOf.get(ev.id)
        if (!p) return
        crowns.hide(palms.indexOf(p))
        regionalPlants.hideWhere((t) => t.crown && Math.hypot(t.x - p.x, t.z - p.z) < 0.4)
        if (ev.state >= 2) {
          trunks.hide(palms.indexOf(p))
          regionalPlants.hideWhere((t) => Math.hypot(t.x - p.x, t.z - p.z) < 0.4)
          felled.add(p)
          ;(p.bar as Barrier).parts = undefined // a stump is the low circle the swing left
          fell(p, ev.yaw)
        }
      } else if (ev.k === 'hut') {
        const h = huts.get(ev.id)
        if (h) burnt(ev.id, h, ev.state, true)
      } else if (ev.k === 'prop' || ev.k === 'stall') {
        const o = targets.get(ev.id)
        if (o) cullTown.edit(o, ev.k === 'prop' ? (m) => m.scale(none) : (m) => m.premultiply(tilt(o)))
      }
    },
    parent,
    fill,
    dispose: regionalPlants.dispose,
    /** Frees what this island holds on the GPU once the hero is far gone (0.26); the engine builds it again on the way back */
    unload() {
      regionalPlants.dispose()
      fill?.dispose()
      parent.removeFromParent()
      parent.traverse((o) => {
        if (o instanceof T.InstancedMesh) o.dispose()
        if (o instanceof T.Mesh && !o.geometry.userData.sharedAsset) o.geometry.dispose()
      })
    },
    update(cam: T.PerspectiveCamera, p: Point, d: number, quality: number) {
      parent.visible = d < 245
      if (!parent.visible) return
      // the hero's journey is what is passed here, and it has the hour
      approach?.update(1 - daylight((p as Point & { hour?: number }).hour ?? 12), clock.value)
      hill.visible = d < 212
      for (const c of camps) {
        const far = dist(c.at, p)
        c.g.visible = far < (fast ? 120 : 170)
        // a crate is a few pixels out there and costs a draw call each: walls, tents and fires stay to the longer range
        for (const o of c.clutter) o.visible = far < (fast ? 70 : 100)
      }
      town.visible = main && dist(place(i, 0, 40), p) < (fast ? 149 : 228)
      if (clock.value - last < (fast ? 0.114 : 0.045)) return
      last = clock.value
      f.setFromProjectionMatrix(m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
      cullTown(cam, f, fast)
      cullHill(cam, f, fast)
      const range = (fast ? 0.55 : 1) * quality
      draw.forEach((v, k) => v(f, cam, [145, 145, 72, 195, 54, 42, 31][k] * range))
      scanDraw.forEach((v, k) => v(f, cam, [90, 90, 48, 32, 44, 36, 32, 28][k] * range)) // SCANS order: triangles are dear
      regionalPlants.update(f, cam, quality)
      fill?.update(f, p, range)
    },
  }
}
