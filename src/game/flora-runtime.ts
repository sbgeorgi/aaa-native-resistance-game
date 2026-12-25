import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { grove, touchDecl, touchGlsl, touchUniforms, type Scatter } from './foliage'
import { mould, part as post, rock, STEP, type Mould, type Part } from './solids'
import { bare, rand, smooth, type Site } from './world'
import { clearLens } from './materials'

type Habit = 'coast' | 'rainforest' | 'cloud' | 'dry'
type Primitive = { geometry: T.BufferGeometry; bark: boolean }
type Plant = { meshes: Primitive[]; height: number; trunk: number; crown: number; palm: boolean } // crown: where the leaves start above the ground

/** Where a trunk stands on a slope: at the lowest ground its foot covers (trunk is .8 of that), or its downhill side hangs in the air */
function foothold(p: Scatter, trunk: number, island: Site) {
  const at = { x: 0, z: 0 }
  let low = p.y
  for (let k = 0; k < 8; k++) {
    at.x = p.x + Math.cos((k * Math.PI) / 4) * trunk * 1.25
    at.z = p.z + Math.sin((k * Math.PI) / 4) * trunk * 1.25
    low = Math.min(low, bare(at, island))
  }
  return Math.max(low, p.y - 1) - .055
}

type Spread = { wide: number; form: Mould }
const spreads = new WeakMap<Plant, Map<number, Spread>>()
/** The longest side of a triangle, its corners at a, b and c in the packed list */
function longest(p: ArrayLike<number>, a: number, b: number, c: number) {
  const abx = p[b] - p[a], aby = p[b + 1] - p[a + 1], abz = p[b + 2] - p[a + 2], acx = p[c] - p[a], acy = p[c + 1] - p[a + 1], acz = p[c + 2] - p[a + 2], bcx = acx - abx, bcy = acy - aby, bcz = acz - abz
  return Math.sqrt(Math.max(abx * abx + aby * aby + abz * abz, acx * acx + acy * acy + acz * acz, bcx * bcx + bcy * bcy + bcz * bcz))
}
/** The bark of a model from its foot to `cut` (model units) as one height field: roots, forks and low limbs, shared by all its trees */
function barkSpread(model: Plant, cut: number): Spread {
  let cuts = spreads.get(model)
  if (!cuts) spreads.set(model, (cuts = new Map()))
  let known = cuts.get(cut)
  if (known) return known
  const at: number[] = []
  let wide = 0, far = 0
  for (const { geometry, bark } of model.meshes) {
    if (!bark) continue
    const p = geometry.getAttribute('position').array, index = geometry.index?.array, count = index?.length ?? p.length / 3 // asFloat() packed them
    for (let t = 0; t + 2 < count; t += 3) {
      const a = 3 * (index ? index[t] : t), b = 3 * (index ? index[t + 1] : t + 1), c = 3 * (index ? index[t + 2] : t + 2)
      if (Math.min(p[a + 1], p[b + 1], p[c + 1]) > cut) continue
      const n = Math.max(1, Math.ceil(longest(p, a, b, c) / 0.12))
      for (let i = 0; i <= n; i++) for (let k = 0; i + k <= n; k++) {
        const o = 1 - (i + k) / n, y = p[a + 1] * o + p[b + 1] * (i / n) + p[c + 1] * (k / n)
        if (y > cut) continue
        const x = p[a] * o + p[b] * (i / n) + p[c] * (k / n), z = p[a + 2] * o + p[b + 2] * (i / n) + p[c + 2] * (k / n)
        at.push(x, y, z)
        wide = Math.max(wide, Math.sqrt(x * x + z * z))
        far = Math.max(far, Math.abs(x), Math.abs(z))
      }
    }
  }
  const n = Math.max(8, Math.min(30, Math.ceil(far / 0.11) + 3)), half = (far * (n - 1)) / (n - 3), top = new Array<number>(n * n).fill(-9) // a bare rim
  for (let i = 0; i < at.length; i += 3) {
    const k = Math.round(((at[i + 2] + half) * (n - 1)) / (2 * half)) * n + Math.round(((at[i] + half) * (n - 1)) / (2 * half))
    top[k] = Math.max(top[k], at[i + 1])
  }
  known = { wide, form: mould(n, half || 1, -0.05, top) }
  cuts.set(cut, known)
  return known
}
/** What the post round a broad-leaved trunk does not hold of the tree as it is drawn, up to over a head; nothing for a clean trunk */
function spread(model: Plant, tree: Scatter, island: Site): Part[] {
  const cut = Math.ceil(1.9 / tree.scale / 0.7) * 0.7, { wide, form } = barkSpread(model, cut), thick = model.trunk * tree.scale
  if ((wide - model.trunk) * tree.scale <= 0.25) return limbs(model, tree, island, thick, 0)
  return [rock(form, tree.x, tree.y, tree.z, tree.yaw, tree.scale), ...limbs(model, tree, island, thick, cut)]
}
type Limb = { key: number; x0: number; x1: number; z0: number; z1: number; lo: number; hi: number; far: number } // a short piece of bark, model units; far: its reach from the axis
const limbLists = new WeakMap<Plant, Limb[]>(), PIECE = 0.35, CLIMB = 2, HEAD = 1.75, LIMBS = 5 // CLIMB: the steepest ground, metres a metre; HEAD: a limb higher over it is walked under; LIMBS: solids a tree's limbs get at most: every step beside it goes through them
/** The bark of a model in short pieces, as far up as a hillside can meet it (shortcut: ground no steeper than CLIMB) */
function limbsOf(model: Plant): Limb[] {
  let list = limbLists.get(model)
  if (list) return list
  const cells = new Map<number, Limb>(), core = model.trunk + 0.07 // closer to the axis the trunk's own post holds it, at any size
  const put = (x: number, y: number, z: number) => {
    const far = Math.sqrt(x * x + z * z)
    if (y > 3.8 + CLIMB * far) return
    const key = (Math.floor(x / PIECE) + 512) * 1048576 + (Math.floor(z / PIECE) + 512) * 1024 + Math.floor(y / PIECE) + 512, o = cells.get(key)
    if (!o) cells.set(key, { key, x0: x, x1: x, z0: z, z1: z, lo: y, hi: y, far })
    else { o.x0 = Math.min(o.x0, x); o.x1 = Math.max(o.x1, x); o.z0 = Math.min(o.z0, z); o.z1 = Math.max(o.z1, z); o.lo = Math.min(o.lo, y); o.hi = Math.max(o.hi, y); o.far = Math.max(o.far, far) }
  }
  for (const { geometry, bark } of model.meshes) {
    if (!bark) continue
    const p = geometry.getAttribute('position').array, index = geometry.index?.array, count = index?.length ?? p.length / 3 // asFloat() packed them
    for (let i = 0; i < p.length; i += 3) put(p[i], p[i + 1], p[i + 2])
    for (let t = 0; t + 2 < count; t += 3) { // and the inside of the large triangles
      const a = 3 * (index ? index[t] : t), b = 3 * (index ? index[t + 1] : t + 1), c = 3 * (index ? index[t + 2] : t + 2)
      const n = Math.ceil(longest(p, a, b, c) / (PIECE / 2))
      if (n > 1) for (let i = 0; i <= n; i++) for (let k = 0; i + k <= n; k++) {
        const o = 1 - (i + k) / n
        put(p[a] * o + p[b] * (i / n) + p[c] * (k / n), p[a + 1] * o + p[b + 1] * (i / n) + p[c + 1] * (k / n), p[a + 2] * o + p[b + 2] * (i / n) + p[c + 2] * (k / n))
      }
    }
  }
  list = [...cells.values()].filter((l) => l.far >= core).sort((a, b) => a.key - b.key) // column by column, from below
  limbLists.set(model, list)
  return list
}
/** Forks and limbs that a body beside the tree meets between knee and head, over the ground they are above: a hillside comes up to limbs that hang
 *  high over the foot. `thick`: radius of the trunk's own post, `held`: up to here (model units) spread() holds the bark */
function limbs(model: Plant, tree: Scatter, island: Site, thick: number, held: number): Part[] {
  const out: Part[] = [], c = Math.cos(tree.yaw) * tree.scale, s = Math.sin(tree.yaw) * tree.scale, at = { x: 0, z: 0 }
  let last: Limb | undefined, high = -Infinity // the ground round the tree, with a metre to spare: most limbs are out of its reach at once
  for (let k = 0; k < 16; k++) {
    const far = k < 8 ? 2 : 4
    at.x = tree.x + Math.cos(k * 0.7854) * far
    at.z = tree.z + Math.sin(k * 0.7854) * far
    high = Math.max(high, bare(at, island) - tree.y)
  }
  high += 1 + HEAD
  const place = (l: Limb) => {
    const x = (l.x0 + l.x1) / 2, z = (l.z0 + l.z1) / 2
    out.push(post(tree.x + x * c + z * s, tree.z + z * c - x * s, 0, 0, Math.max(0.05, (Math.hypot(l.x1 - l.x0, l.z1 - l.z0) / 2) * tree.scale - 0.06), 0, tree.y + l.lo * tree.scale, tree.y + l.hi * tree.scale))
  }
  for (const l of limbsOf(model)) {
    if (l.lo * tree.scale > high || l.hi <= held || l.far * tree.scale < thick + 0.12) continue
    const x = (l.x0 + l.x1) / 2, z = (l.z0 + l.z1) / 2
    at.x = tree.x + x * c + z * s
    at.z = tree.z + z * c - x * s
    const g = bare(at, island) - tree.y
    if (l.lo * tree.scale > g + HEAD || l.hi * tree.scale < g + STEP) continue
    if (last && l.key === last.key + 1) last = { key: l.key, x0: Math.min(last.x0, l.x0), x1: Math.max(last.x1, l.x1), z0: Math.min(last.z0, l.z0), z1: Math.max(last.z1, l.z1), lo: last.lo, hi: l.hi, far: 0 } // on top of the last: one post
    else { if (last) place(last); last = l }
  }
  if (last) place(last)
  while (out.length > LIMBS) { // the closest two become one post round both
    let a = 0, b = 1, wide = Infinity
    for (let i = 0; i < out.length; i++) for (let k = i + 1; k < out.length; k++) {
      const w = Math.hypot(out[i].x - out[k].x, out[i].z - out[k].z) + out[i].round + out[k].round
      if (w < wide) { a = i; b = k; wide = w }
    }
    const o = out[a], [p] = out.splice(b, 1), d = Math.hypot(p.x - o.x, p.z - o.z), r = Math.max(o.round, p.round, wide / 2), t = d ? (r - o.round) / d : 0
    out[a] = post(o.x + (p.x - o.x) * t, o.z + (p.z - o.z) * t, 0, 0, r, 0, Math.min(o.lo, p.lo), Math.max(o.hi, p.hi))
  }
  return out
}
/** Barriers are looked up by their circle and 8 m cells: one whose limbs reach further than that margin gets a wider circle */
function widen(bar: { r: number }, tree: Scatter, parts: Part[]) {
  for (const o of parts) bar.r = Math.max(bar.r, Math.max(Math.abs(o.x - tree.x), Math.abs(o.z - tree.z)) - 3.5)
}
type Twin = { x: number; z: number; crown: boolean; hide: () => void }
// Forest sight lines (0.20): leaves start this high on an inland tree, and tree plates closer than PLATE_NEAR (view depth) fade over their last 10 m
export const CROWN_BASE = 4.4, PLATE_NEAR = 30
const packs = new Map<string, Promise<Plant[]>>()
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
function asFloat(attr: T.BufferAttribute | T.InterleavedBufferAttribute) {
  const points = new Float32Array(attr.count * 3)
  for (let i = 0; i < attr.count; i++) { points[i*3] = attr.getX(i); points[i*3+1] = attr.getY(i); points[i*3+2] = attr.getZ(i) }
  return new T.BufferAttribute(points, 3)
}
// Atlas tiles [u0, v0, u1, v1]: leaf twigs, a palmate twig, single long leaves, a pinnate frond
type Tile = readonly [number, number, number, number]
const TWIGS: Tile[] = [[.013, .502, .485, .998], [.037, .012, .43, .484]], PALMATE: Tile = [.5, .502, .998, .998]
const LONG: Tile[] = [[.507, .004, .618, .496], [.758, .004, .867, .496]], FROND: Tile = [.632, .006, .743, .49]
// The packs carry no leaf uv, so every card sampled one flat green texel and read as a paddle. The cards are rebuilt here:
// broad-leaf crowns become crossed twig clusters, palms, ferns and herbs keep their blades with a leaf laid on.
function dress(source: T.BufferGeometry, species: string) {
  const at = source.attributes.position, nor = source.attributes.normal, col = source.attributes.color, ix = source.index
  if (!ix || !nor || !col) return source
  const root = Array.from({ length: at.count }, (_, i) => i), find = (i: number) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i }
  for (let i = 0; i < ix.count; i += 3) { root[find(ix.getX(i))] = find(ix.getX(i + 1)); root[find(ix.getX(i + 1))] = find(ix.getX(i + 2)) }
  const parts = new Map<number, { ids: number[]; tris: number[] }>()
  for (let i = 0; i < at.count; i++) { const r = find(i); (parts.get(r) ?? parts.set(r, { ids: [], tris: [] }).get(r)!).ids.push(i) }
  for (let i = 0; i < ix.count; i += 3) parts.get(find(ix.getX(i)))!.tris.push(ix.getX(i), ix.getX(i + 1), ix.getX(i + 2))
  const leafy = /palm|fern|cycad|heliconia|ginger|anthurium|vine|airplant|star|bromeliad|orchid|sobralia|pitcairnia|lavender|dropseed|paspalum|agave|cactus|pear|glory|bean/.test(species)
  const tiles = /ceiba|fig|almond|earpod/.test(species) ? [PALMATE, TWIGS[0]] : TWIGS
  const rng = rand([...species].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 999983, 7))
  const mean = (ids: number[], a: T.BufferAttribute | T.InterleavedBufferAttribute) => ids.reduce((v, i) => v.add(new T.Vector3(a.getX(i), a.getY(i), a.getZ(i))), new T.Vector3()).divideScalar(ids.length)
  // a blade is five rows of three points; stems, petals and flower hearts are something else and keep their shape
  const list = [...parts.values()].map((p) => { const hue = mean(p.ids, col); return { ...p, hue, petal: hue.x > hue.y * 1.02, blade: p.ids.length === 15, mid: mean(p.ids, at) } })
  const leaves = list.filter((p) => p.blade && !p.petal)
  if (!leaves.length) return source
  const crown = leaves.reduce((v, p) => v.add(p.mid), new T.Vector3()).divideScalar(leaves.length)
  const radius = Math.max(.25, leaves.map((p) => p.mid.distanceTo(crown)).sort((a, b) => a - b)[Math.floor(leaves.length * .9)])
  let low = Infinity, high = -Infinity
  for (const p of leaves) { low = Math.min(low, p.mid.y); high = Math.max(high, p.mid.y) }
  const out = { position: [] as number[], normal: [] as number[], color: [] as number[], uv: [] as number[] }, index: number[] = []
  const n = new T.Vector3(), q = new T.Vector3()
  const vertex = (p: T.Vector3, normal: T.Vector3, r: number, g: number, b: number, u: number, v: number) => {
    out.position.push(p.x, p.y, p.z); out.normal.push(normal.x, normal.y, normal.z); out.color.push(r, g, b); out.uv.push(u, v)
    return out.position.length / 3 - 1
  }
  // one soft rounded normal over the whole crown, a darker heart and a lighter top
  // bent well upwards: seen from below, a crown still catches the sky instead of turning its back to it
  const round = (p: T.Vector3) => { n.copy(p).sub(crown).divideScalar(radius); n.y = n.y * .6 + .7; return n.normalize() }
  const rise = (p: T.Vector3) => T.MathUtils.clamp((p.y - low) / Math.max(.2, high - low), 0, 1)
  const depth = (p: T.Vector3) => (.74 + .46 * smooth(.15, 1.05, p.distanceTo(crown) / radius)) * (.88 + .28 * rise(p))
  for (const part of list) {
    if (!part.blade || part.petal) {
      const seat = new Map<number, number>(), uv = part.petal ? [.94, .25] : [.002, .002]
      for (const i of part.ids) seat.set(i, vertex(q.fromBufferAttribute(at, i), n.fromBufferAttribute(nor, i), col.getX(i), col.getY(i), col.getZ(i), uv[0], uv[1]))
      for (const i of part.tris) index.push(seat.get(i)!)
      continue
    }
    // the blade's long and cross axes (power iteration on its points)
    const pts = part.ids.map((i) => new T.Vector3().fromBufferAttribute(at, i).sub(part.mid))
    const axis = (skip?: T.Vector3) => {
      const v = new T.Vector3(.53, .31, .79)
      for (let k = 0; k < 12; k++) {
        const sum = new T.Vector3()
        for (const p of pts) sum.addScaledVector(p, p.dot(v))
        if (skip) sum.addScaledVector(skip, -sum.dot(skip))
        if (sum.lengthSq() < 1e-16) break
        v.copy(sum.normalize())
      }
      return v
    }
    const along = axis(), side = axis(along)
    let from = 0, to = 0, half = 1e-4
    for (const p of pts) { from = Math.min(from, p.dot(along)); to = Math.max(to, p.dot(along)); half = Math.max(half, Math.abs(p.dot(side))) }
    const long = to - from, base = part.mid.clone().addScaledVector(along, from), tip = part.mid.clone().addScaledVector(along, to)
    if (Math.hypot(base.x, base.z) > Math.hypot(tip.x, tip.z)) { along.negate(); [from, to] = [-to, -from] }
    const shade = .84 + rng() * .36, warm = rng() - .5, r = part.hue.x * shade * (1 + warm * .42), g = part.hue.y * shade, b = part.hue.z * shade * (1 - warm * .3)
    if (leafy) {
      const tile = /fern|cycad/.test(species) ? FROND : LONG[rng() < .5 ? 0 : 1], wide = /fern|cycad|palm/.test(species) ? 1.45 : 1.12
      const seat = new Map<number, number>()
      for (const i of part.ids) {
        const p = q.fromBufferAttribute(at, i).sub(part.mid), t = T.MathUtils.clamp((p.dot(along) - from) / long, 0, 1), x = p.dot(side)
        p.addScaledVector(side, x * (wide - 1)).add(part.mid)
        const own = new T.Vector3().fromBufferAttribute(nor, i)
        if (own.y < 0) own.negate()
        own.addScaledVector(round(p), .8).normalize()
        const lit = (.72 + .4 * t) * (.8 + .2 * depth(p))
        seat.set(i, vertex(p, own, r * lit, g * lit, b * lit, (tile[0] + tile[2]) / 2 + (x / half) * (tile[2] - tile[0]) * .5, tile[1] + t * (tile[3] - tile[1])))
      }
      for (const i of part.tris) index.push(seat.get(i)!)
      continue
    }
    const flat = new T.Vector3().crossVectors(along, side)
    for (let k = 0; k < 2; k++) {
      const size = long * (1.42 + rng() * .5) * (k ? .86 : 1), turn = k * 1.45 + (rng() - .5) * .8, tile = tiles[rng() < .5 ? 0 : 1]
      const up = along.clone().addScaledVector(flat, (rng() - .5) * .5).normalize(), across = side.clone().multiplyScalar(Math.cos(turn)).addScaledVector(flat, Math.sin(turn))
      const foot = part.mid.clone().addScaledVector(up, -size * .5)
      if (k) { foot.x += (rng() - .5) * long * .9; foot.y += (rng() - .5) * long * .6; foot.z += (rng() - .5) * long * .9 }
      const corner = [0, 1, 2, 3].map((c) => {
        const t = c >> 1, s = (c & 1) - .5, p = foot.clone().addScaledVector(up, size * t).addScaledVector(across, size * .94 * s), d = depth(p)
        const young = .3 * rise(p) * t // the upper tips are the new leaves: yellower
        return vertex(p, round(p), r * d * (1 + young), g * d * (1 + young * .6), b * d * (1 - young * .4), tile[0] + (s + .5) * (tile[2] - tile[0]), tile[1] + t * (tile[3] - tile[1]))
      })
      index.push(corner[0], corner[1], corner[2], corner[2], corner[1], corner[3])
    }
  }
  const made = new T.BufferGeometry()
  for (const [name, data] of Object.entries(out)) made.setAttribute(name, new T.Float32BufferAttribute(data, name === 'uv' ? 2 : 3))
  made.setIndex(index)
  made.computeBoundingBox(); made.computeBoundingSphere()
  made.userData.sharedAsset = true
  return made
}
function pack(habitat: Habit, rich: boolean) {
  const key = `${habitat}${rich ? 1 : 0}`
  if (!packs.has(key)) packs.set(key, loader.loadAsync(`/flora/pack-${habitat}.glb`).then(({ scene }) => {
    scene.updateMatrixWorld(true)
    return scene.children.map((node) => {
      let height = 0, trunk = 0, crown = 99
      const meshes: Primitive[] = []
      node.traverse((m) => {
        if (!(m instanceof T.Mesh)) return
        const geometry = m.geometry.clone()
        geometry.setAttribute('position', asFloat(geometry.attributes.position))
        if (geometry.attributes.normal) geometry.setAttribute('normal', asFloat(geometry.attributes.normal))
        geometry.applyMatrix4(m.matrixWorld)
        geometry.computeBoundingBox(); geometry.computeBoundingSphere()
        geometry.userData.sharedAsset = true
        height = Math.max(height, geometry.boundingBox?.max.y ?? 0)
        const bark = !Array.isArray(m.material) && m.material.name.includes('Bark')
        // kiln writes the leaf atlas coordinates as _LEAF (0.30): they become the uv of the leaf cards
        const cell = geometry.getAttribute('_leaf')
        if (cell) {
          const uv = new Float32Array(cell.count * 2)
          for (let i = 0; i < cell.count; i++) { uv[i * 2] = cell.getX(i); uv[i * 2 + 1] = cell.getY(i) }
          geometry.deleteAttribute('_leaf')
          geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
        }
        // the trunk's footprint (bark within a metre of the ground), so the collision circle can match the model
        if (bark) { for (let v = 0, p = geometry.attributes.position; v < p.count; v++) if (p.getY(v) < 1) trunk = Math.max(trunk, Math.hypot(p.getX(v), p.getZ(v))) }
        else crown = Math.min(crown, geometry.boundingBox?.min.y ?? 0)
        // phones keep the plain cards
        meshes.push({ geometry: rich && !bark && !cell ? dress(geometry, node.name.replace(/__.*/, '')) : geometry, bark })
      })
      return { meshes, height, trunk: Math.min(1.6, trunk * 0.8), crown, palm: /palm/.test(node.name) }
    }).filter((p) => p.meshes.length)
  }).catch((error) => { packs.delete(key); throw error }))
  return packs.get(key)!
}
// The leaf atlas: scanned leaves composed into twigs (tools/scans/pack-leaves.py), shared by every island
let atlas: { map: T.Texture; normal: T.Texture } | undefined
function leafAtlas(compact: boolean) {
  if (atlas) return atlas
  const load = new T.TextureLoader(), map = load.load('/flora/leaves.webp'), normal = load.load('/flora/leaves-n.webp')
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = compact ? 4 : 8
  for (const t of [map, normal]) t.userData.sharedAsset = true
  return (atlas = { map, normal })
}
let trunk: T.Texture | undefined
function trunkBark(compact: boolean) {
  if (trunk) return trunk
  trunk = new T.TextureLoader().load('/textures/trunk.jpg')
  trunk.colorSpace = T.SRGBColorSpace
  trunk.wrapS = trunk.wrapT = T.RepeatWrapping
  trunk.anisotropy = compact ? 6 : 8
  trunk.userData.sharedAsset = true
  return trunk
}
// wood: the forest you walk under. spots: where its trees stand; plateNear: raised once they do, so the tree plates around the camera give way; bark: their trunk texture
export function nativeGrove(parent: T.Group, island: Site, trees: Scatter[], understory: Scatter[], clock: T.IUniform<number>, wind: T.IUniform<number>, compact: boolean,
  wood?: { spots: Scatter[]; plateNear: T.IUniform<number>; bark: T.Texture }) {
  let alive = true, loaded = false
  const root = new T.Group(), draw: { far: number; show: ReturnType<typeof grove> }[] = []
  // Every drawn instance with its position, so a felled or cut original can take its twin with it (also before the pack has loaded)
  const twins: Twin[] = [], gone: ((t: Twin) => boolean)[] = []
  parent.add(root)
  const index = island.id
  const habitat: Habit = index === 6 || index === 3 || index === 7 ? 'dry' : index === 5 || (index > 7 && island.peak > 100) ? 'cloud' : index === 2 || index === 1 || (index > 7 && island.peak >= 68) ? 'rainforest' : 'coast'
  const rng = rand(7177 + island.id * 1777)
  function start() {
    loaded = true
    pack(habitat, !compact).then((models) => {
      if (!alive || !models.length) return
      const art = leafAtlas(compact)
      const leaf = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: .6, metalness: 0.0, envMapIntensity: 0.55, map: art.map, alphaTest: .42,
        ...(compact ? {} : { normalMap: art.normal, normalScale: new T.Vector2(.8, .8) }) })
      const bark = new T.MeshStandardMaterial({ vertexColors: true, roughness: .88, metalness: 0.0, envMapIntensity: 0.62, color: 0xf4e5cc, side: T.FrontSide })
      const flutter = (material: T.MeshStandardMaterial, gain: number, bend = false, grain?: T.Texture) => {
        material.onBeforeCompile = (shader) => {
          shader.uniforms.floraclock = clock; shader.uniforms.florawind = wind
          if (bend) Object.assign(shader.uniforms, touchUniforms)
          const vary = grain ? 'varying vec3 barkPoint; varying vec3 barkAxis;\n' : ''
          shader.vertexShader = `uniform float floraclock; uniform float florawind;\n${vary}${bend ? touchDecl : ''}${shader.vertexShader}`.replace('#include <begin_vertex>', `
            #include <begin_vertex>
            ${grain ? 'barkPoint = (instanceMatrix * vec4(position, 1.0)).xyz; barkAxis = mat3(instanceMatrix) * normal;' : ''}
            float height=max(0.,position.y);
            vec3 offset=instanceMatrix[3].xyz;
            float gust=sin(floraclock*1.4+offset.x*.103+offset.z*.079)+.37*sin(floraclock*2.2+offset.z*.18);
            float flex=height*(.21+.31*tanh(height*.32))*${gain.toFixed(3)};
            transformed.x+=flex*gust*(.8+florawind*.30)+.016*sin(floraclock*5.8+position.z*5.1)*smoothstep(.18,1.1,height)*${gain.toFixed(3)};
            transformed.z+=flex*.42*cos(floraclock*1.24+offset.z*.093);
          ${bend ? touchGlsl('smoothstep(.1,1.2,height)', 'floraclock', false) : ''}`)
          if (gain > 0.18) {
            // Scanned leaves (0.30): the atlas gives the picture, the plant's own colour only leans it towards its species. Cards thin out
            // in the small mips, so their cut-out grows with distance; the light that comes through a leaf is warmer than the light off it.
            shader.fragmentShader = clearLens(shader.fragmentShader, 5.5)
              .replace('#include <map_fragment>', `
                vec4 leafTex = texture2D(map, vMapUv);
                float mipLeaf = max(0., .5 * log2(max(dot(dFdx(vMapUv), dFdx(vMapUv)), dot(dFdy(vMapUv), dFdy(vMapUv))) * 4194304.));
                diffuseColor.a = leafTex.a * (1. + mipLeaf * .14); // boosted harder, a far card closes into a hard-edged board
              `)
              .replace('#include <color_fragment>', `
                float leafLum = dot(vColor.rgb, vec3(.2126, .7152, .0722));
                vec3 leafHue = vColor.rgb / max(leafLum, .02);
                bool petal = vMapUv.x > .9 && vMapUv.y < .5;
                diffuseColor.rgb = petal ? vColor.rgb : leafTex.rgb * mix(vec3(1.), leafHue, .42) * clamp(leafLum * 5.6, .72, 1.75);
              `)
              .replace('#include <normal_fragment_begin>', `
                float faceDirection = gl_FrontFacing ? 1.0 : -1.0; // the crown's own soft normal holds for both faces of a card
                vec3 normal = normalize(vNormal);
                #ifdef USE_NORMALMAP_TANGENTSPACE
                  mat3 tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv);
                #endif
                vec3 nonPerturbedNormal = normal;
              `)
              .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularF90 = .14; // a card seen edge-on is all Fresnel: uncapped it mirrors the sky')
              .replace('#include <lights_fragment_end>', `
                #include <lights_fragment_end>
                #if NUM_DIR_LIGHTS > 0
                  float through = pow(clamp(dot(normalize(vViewPosition), -directionalLights[0].direction) * .5 + .5, 0., 1.), 3.) + .22;
                  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.35, 1.2, .42) * directionalLights[0].color * through * .34 * mix(.3, 1., leafShade);
                  // light scattered down through the crown: no side of it goes black
                  float leafRim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.);
                  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.05, 1.3, .55) * (.14 + .22 * leafRim) * clamp(directionalLights[0].color.g / 2.6, .1, 1.);
                #endif
              `)
              .replace('void main() {', 'float leafShade = 1.;\nvoid main() {')
              .replace('#include <lights_fragment_begin>', T.ShaderChunk.lights_fragment_begin.replace(
                'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
                'float leafSh = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0; directLight.color *= mix(.34, 1., leafSh); leafShade = min(leafShade, leafSh);'))
          } else if (grain) {
            // The models carry no UVs: the bark texture is laid on from three sides, in the tree's own space so the wind does not slide it.
            // A trunk between the lens and the hero thins out (the camera boom passes forest trunks).
            shader.uniforms.barkMap = { value: grain }
            // The models' own bark colour is near black (0.10, 0.06, 0.04): part of its hue stays, the brightness comes from the texture.
            // Sides read the texture turned a quarter, so its ridges run up the trunk.
            shader.fragmentShader = clearLens(`${vary}uniform sampler2D barkMap;\n${shader.fragmentShader}`, 4.2).replace('#include <color_fragment>', `
              #include <color_fragment>
              vec3 bw = pow(abs(normalize(barkAxis)), vec3(4.0)); bw /= max(.0001, bw.x + bw.y + bw.z);
              vec3 bp = barkPoint * .8;
              vec3 ridges = texture2D(barkMap, bp.yz).rgb * bw.x + texture2D(barkMap, bp.xz).rgb * bw.y + texture2D(barkMap, bp.yx).rgb * bw.z;
              diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.333))), diffuseColor.rgb, .55) * ridges * 9.;
            `)
          }
        }
        material.customProgramCacheKey = () => `flora30-${gain}-${bend}-${grain ? 1 : 0}`
      }
      flutter(leaf, .195, !compact); flutter(bark, .16, false, wood ? trunkBark(compact) : undefined) // understory leaves part for the hero (desktop)
      const types = compact ? 9 : 17
      const offset = Math.floor(rng() * models.length)
      const list = Array.from({ length: types }, (_, k) => ({ model: models[(offset + 13 * k) % models.length], points: [] as Scatter[] }))
      for (const [points, wantTree] of [[trees, true], [understory, false]] as const) {
        const choices = list.filter((entry) => (entry.model.height > 2.82) === wantTree)
        if (!choices.length) continue
        const count = Math.min(points.length, (compact ? 52 : 138) * (wantTree ? .68 : 1.4)), stride = Math.max(1, Math.floor(points.length / Math.max(1, count)))
        for (let i = 0; i < points.length && i < count * stride; i += stride) {
          const p = points[i], height = p.y
          const coastalRoot = habitat === 'coast' ? -0.16 : 1.0
          if (height < coastalRoot || (habitat === 'dry' && height > 73)) continue
          const entry = choices[Math.floor(rng() * choices.length)]
          const age = .57 + rng() * .58
          // a tree stands on its collision circle (the rng draws stay, so the picks after it do not move)
          const jx = (rng() - .5) * 1.1, jz = (rng() - .5) * 1.1, scale = age * (wantTree ? .82 : .96)
          const plant: Scatter = { x: p.x + (wantTree ? 0 : jx), z: p.z + (wantTree ? 0 : jz), y: wantTree ? foothold(p, entry.model.trunk * scale, island) : p.y - .055, yaw: p.yaw + rng() * 4, scale, light: .79 + rng() * .27 + smooth(0, 90, height) * .1 }
          entry.points.push(plant)
          if (wantTree && p.bar && !p.bar.s) p.bar.r = Math.max(p.bar.r, entry.model.trunk * scale)
          // this tree stands in the palm's place beside its trunk: an upright post as thick as its own, on to the palm's height, and what spreads from it
          const palm = p.bar as { parts?: Part[]; h: number; s?: number } | undefined
          if (wantTree && p.bar && palm?.parts && palm.s !== 2) {
            const more = spread(entry.model, plant, island)
            palm.parts.push(post(p.x, p.z, 0, 0, entry.model.trunk * scale, 0, -99, palm.h), ...more)
            widen(p.bar, plant, more)
          }
        }
      }
      // The forest (0.20): a trunk to walk around and a crown lifted clear of the camera boom. Picked last, so the picks above do not move
      // trunk < .8 leaves out the buttressed giants and the mangroves: their roots reach 2-5 m out at head height, across the view and past the collision circle
      const tall = list.filter((entry) => entry.model.height > 2.82 && entry.model.crown > 1.7 && entry.model.crown < 99 && entry.model.trunk < .8), rooted = new Set<Scatter>()
      if (tall.length && wood) for (const p of wood.spots) {
        const drawn = tall[Math.floor(rng() * tall.length)]
        // one in ten stands above the line, a palm when the pack dealt one (by place, so the draws above stay as they were)
        const high = Math.abs(Math.sin(p.x * 7.13 + p.z * 3.77)) < .16
        const entry = (high && tall.find((e) => e.model.palm)) || drawn
        const scale = Math.min(9, Math.max(.55, CROWN_BASE / entry.model.crown)) * (.95 + rng() * .3) * (high ? 1.35 : 1)
        const tree: Scatter = { x: p.x, z: p.z, y: foothold(p, entry.model.trunk * scale, island), yaw: p.yaw, scale, light: .79 + rng() * .27, reach: compact ? 60 : 90 }
        entry.points.push(tree); rooted.add(tree)
        if (p.bar) {
          p.bar.r = Math.max(.34, entry.model.trunk * scale)
          const bar = p.bar as { r: number; h: number; parts?: Part[] }, more = limbs(entry.model, tree, island, bar.r, 0)
          if (more.length) { bar.parts = [post(p.x, p.z, 0, 0, bar.r, 0, -99, bar.h), ...more]; widen(bar, tree, more) }
        }
      }
      if (rooted.size && wood) wood.plateNear.value = PLATE_NEAR
      for (const { model, points } of list) if (points.length) for (const part of model.meshes) {
        const show = grove(root, part.geometry, part.bark ? bark : leaf, points, !compact && model.height > 3.3)
        draw.push({ show, far: model.height > 3 ? (compact ? 98 : 155) : (compact ? 45 : 72) })
        // a forest tree is no twin: a cut or a felled palm never takes it
        points.forEach((pt, i) => { if (!rooted.has(pt)) twins.push({ x: pt.x, z: pt.z, crown: !part.bark && model.height > 2.82, hide: () => show.hide(i) }) })
      }
      for (const t of twins) if (gone.some((f) => f(t))) t.hide()
      if (!draw.length) { leaf.dispose(); bark.dispose() }
      root.updateMatrixWorld(true)
    }).catch(() => { /* Keep the original grove available on interrupted/failed loads. */ })
  }
  return {
    update(frustum: T.Frustum, eye: T.Camera, quality: number) {
      if (!loaded) start()
      for (const batch of draw) batch.show(frustum, eye, batch.far * quality)
    },
    hideWhere(match: (t: Twin) => boolean) {
      gone.push(match)
      for (const t of twins) if (match(t)) t.hide()
    },
    dispose() { alive = false },
  }
}
