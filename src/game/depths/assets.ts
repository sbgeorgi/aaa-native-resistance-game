// The temple library (public/depths, built by tools/pack-depths.py), loaded per temple and freed when no temple holds it.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { markShared } from '../assets'

/** map and emissiveMap (already coloured: emissive white) are sRGB; arm is R = AO, G = roughness, B = height, so it serves aoMap and roughnessMap but never metalnessMap. */
export type Surface = { map: T.Texture; normalMap: T.Texture; arm: T.Texture; emissiveMap?: T.Texture; metalness: number }
/** Positions are quantised: an instance matrix is place × matrix. The placed origin is the prop's base centre. */
export type PropPart = { name: string; geometry: T.BufferGeometry; material: T.Material; matrix: T.Matrix4 }
export type DepthAssets = {
  wall: Surface
  floor: Surface
  surfaces: Record<string, Surface> // by manifest id: wall, floor, the temple's extras, the frieze band and the seal
  props: Record<string, PropPart[]> // by manifest id
  stones: Record<string, PropPart[][]> // the two rock sets, one entry per stone, each on its own base centre
  dispose(): void
}

/** By j.cave. */
export const TEMPLE_SETS: readonly { wall: string; floor: string; extra: readonly string[]; art: string; props: readonly string[] }[] = [
  { wall: 'coral-limestone-wall', floor: 'sandstone-ashlar', extra: ['gold-spiral'], art: 'vault-dawn', props: ['idol-manta'] },
  { wall: 'grey-ashlar-wall', floor: 'seaworn-tiles', extra: [], art: 'vault-rain', props: ['idol-manta', 'rock-reef-set'] },
  { wall: 'mossy-wall', floor: 'leaf-mud-floor', extra: ['flagstone-floor', 'lichen-moss-rock'], art: 'vault-root', props: ['idol-whale', 'root-mass', 'root-single', 'wood-deadtrunk', 'wood-stump'] },
  { wall: 'barnacle-coral-wall', floor: 'seaworn-tiles', extra: [], art: 'vault-drowned', props: ['idol-manta', 'rock-reef-set'] },
  { wall: 'coral-limestone-wall', floor: 'flagstone-floor', extra: ['salt-crust'], art: 'vault-salt', props: ['idol-shark'] },
  { wall: 'stacked-slate-wall', floor: 'star-slate', extra: [], art: 'vault-star', props: ['idol-whale'] },
  { wall: 'basalt-rock-wall', floor: 'basalt-lava-floor', extra: [], art: 'vault-ash', props: ['idol-shark', 'rock-basalt'] },
  {
    wall: 'stacked-slate-wall',
    floor: 'iron-hall-tiles',
    extra: [],
    art: 'vault-iron',
    // Castilian goods appear here only: never on a native altar
    props: ['loot-saint-statue', 'loot-goblets', 'loot-candelabra', 'flame-lion', 'inv-chandelier', 'inv-gate', 'inv-door', 'inv-cannon', 'rack-estoc', 'rack-shield', 'rack-mace', 'rack-hammer'],
  },
]
const EVERY_TEMPLE = ['glyph-relief-band', 'sun-seal-disc']
const EVERY_PROP = ['brazier-stone-ring', 'offering-conch', 'offering-gold-vase', 'offering-copper-urn', 'pot-clay', 'pot-lidded', 'inv-barrel', 'inv-crate', 'inv-crate-long', 'loot-chest', 'rock-moss-set', 'rock-boulder']
const SETS_OF_STONES = ['rock-moss-set', 'rock-reef-set']
const GLOWS = ['basalt-lava-floor', 'star-slate']

export const depthsArt = (id: string) => `${'/depths/art/'}${id}.webp`

type Held = { value: Promise<unknown>; users: number }
const cache = new Map<string, Held>()

function hold<V>(url: string, load: () => Promise<V>, free: (v: V) => void, releases: (() => void)[]) {
  let h = cache.get(url)
  if (!h) {
    const made = (h = { value: load(), users: 0 })
    cache.set(url, made)
    // a failed download is asked for again next time
    made.value.catch(() => cache.get(url) === made && cache.delete(url))
  }
  const held = h
  held.users++
  releases.push(() => {
    if (--held.users) return
    if (cache.get(url) === held) cache.delete(url)
    held.value.then((v) => free(v as V), () => {})
  })
  return held.value as Promise<V>
}

function texture(url: string, srgb: boolean, low: boolean, releases: (() => void)[]) {
  return hold(url, async () => {
    const t = await new T.TextureLoader().loadAsync(url)
    if (srgb) t.colorSpace = T.SRGBColorSpace
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = low ? 2 : 8
    markShared(t)
    return t
  }, (t) => t.dispose(), releases)
}

async function surface(id: string, low: boolean, small: boolean, releases: (() => void)[]): Promise<Surface> {
  const get = (key: string, srgb = false) => texture(`${'/depths/tex/'}${id}-${key}${small ? '-512' : ''}.webp`, srgb, low, releases)
  const [map, normalMap, arm, emissiveMap] = await Promise.all([get('c', true), get('n'), get('m'), GLOWS.includes(id) ? get('e', true) : undefined])
  return { map, normalMap, arm, emissiveMap, metalness: id === 'gold-spiral' ? 1 : 0 }
}

/** Moves a group of parts so that its base centre is the origin. */
function ground(parts: PropPart[]) {
  const box = new T.Box3(), one = new T.Box3()
  for (const p of parts) {
    p.geometry.computeBoundingBox()
    box.union(one.copy(p.geometry.boundingBox!).applyMatrix4(p.matrix))
  }
  const shift = new T.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
  return parts.map((p) => ({ ...p, matrix: shift.clone().multiply(p.matrix) }))
}

// prop maps ship at 1024: only what stands large keeps 512, or one temple passes the 100 MB texture budget
const BIG = /^(idol|rock|root)-|^loot-(chest|saint-statue)$/

async function shrink(materials: readonly T.Material[], cap: number) {
  const sources = new Set(materials.flatMap((m) => Object.values(m).flatMap((v) => (v instanceof T.Texture ? [v.source] : []))))
  await Promise.all([...sources].map(async (source) => {
    const full = source.data as ImageBitmap
    if (full.width <= cap) return
    source.data = await createImageBitmap(full, { resizeWidth: cap, resizeHeight: Math.round((cap * full.height) / full.width), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    full.close?.()
  }))
}

/**
 * Thin a scan to about `most` triangles by snapping corners to a grid. Only the index is
 * rewritten (kept corners keep their own uv and normal), so quantised attributes stay as they ship.
 * shortcut: vertex clustering, not an edge collapse; ship packed LODs if a prop ever reads ragged.
 */
export function thin(g: T.BufferGeometry, most: number) {
  const index = g.index, at = g.attributes.position
  if (!index || index.count <= most * 3) return
  g.computeBoundingBox()
  const { min, max } = g.boundingBox!, span = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) || 1
  let out: number[] = []
  for (let cells = 40; cells >= 6; cells = Math.floor(cells * 0.8)) {
    const first = new Map<number, number>(), to = new Uint32Array(at.count), k = cells / span
    for (let i = 0; i < at.count; i++) {
      const key = Math.round((at.getX(i) - min.x) * k) + 64 * (Math.round((at.getY(i) - min.y) * k) + 64 * Math.round((at.getZ(i) - min.z) * k))
      let v = first.get(key)
      if (v === undefined) first.set(key, (v = i))
      to[i] = v
    }
    out = []
    for (let i = 0; i < index.count; i += 3) {
      const a = to[index.getX(i)], b = to[index.getX(i + 1)], c = to[index.getX(i + 2)]
      if (a !== b && b !== c && c !== a) out.push(a, b, c)
    }
    if (out.length <= most * 3) break
  }
  g.setIndex(out)
}

function prop(id: string, low: boolean, releases: (() => void)[]) {
  const cap = !low && BIG.test(id) ? 512 : 256
  // the fragment never reaches the server: it only keys the cache by size
  const url = `${'/depths/props/'}${id}.glb#${cap}${low ? 'low' : ''}`
  return hold(url, async () => {
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)
    scene.updateMatrixWorld(true)
    markShared(scene)
    const parts: PropPart[] = []
    scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const material = o.material as T.Material
      for (const v of Object.values(material)) if (v instanceof T.Texture) markShared(v)
      // the scanned crates are fresh varnish: weathered, they sit in a temple
      if (id.startsWith('inv-crate')) (material as T.MeshStandardMaterial).color.set(0x8a7c70)
      let matrix = o.matrixWorld.clone()
      // the cannon ships skinned in its bind pose: any joint of a part places it (and holds the de-quantisation)
      if (o instanceof T.SkinnedMesh) {
        const joint = o.geometry.getAttribute('skinIndex').getX(0)
        matrix = o.skeleton.bones[joint].matrixWorld.clone().multiply(o.skeleton.boneInverses[joint]).multiply(o.bindMatrix)
        o.geometry.deleteAttribute('skinIndex')
        o.geometry.deleteAttribute('skinWeight')
      }
      parts.push({ name: o.name, geometry: o.geometry, material, matrix })
    })
    await shrink(parts.map((p) => p.material), cap)
    // a set of stones is one stone per part; a statue or a root mass keeps more than a jar
    // a desktop jar or rock needs a fraction of its scan too; gates and doors are thin bars, which clustering would tear
    if (low) for (const p of parts) thin(p.geometry, SETS_OF_STONES.includes(id) ? 120 : (/statue|bust|^idol/.test(id) ? 2000 : /^root/.test(id) ? 1500 : 450) / parts.length)
    else if (!/^inv-(gate|door)$/.test(id)) for (const p of parts) thin(p.geometry, SETS_OF_STONES.includes(id) ? 800 : /statue|bust|^idol|lion|^loot-chest/.test(id) ? 4000 / parts.length : /^(root|wood)/.test(id) ? 3000 : 1400 / Math.min(parts.length, 3))
    return { whole: ground(parts), stones: SETS_OF_STONES.includes(id) ? parts.map((p) => ground([p])) : undefined }
  }, ({ whole }) => {
    for (const { geometry, material } of whole) {
      geometry.dispose()
      for (const v of Object.values(material))
        if (v instanceof T.Texture) {
          v.dispose()
          ;(v.image as Partial<ImageBitmap> | undefined)?.close?.()
        }
      material.dispose()
    }
  }, releases)
}

/** `more` adds prop ids a floor plan asks for beyond the temple's own list. Call dispose() once the temple is left. */
export async function loadDepths(site: number, low: boolean, more: readonly string[] = []): Promise<DepthAssets> {
  const set = TEMPLE_SETS[site], releases: (() => void)[] = []
  const dispose = () => releases.splice(0).forEach((release) => release())
  const ids = [...new Set([set.wall, set.floor, ...set.extra, ...EVERY_TEMPLE])] // overlays and the seal stay 512 on desktop too (texture budget)
  const wanted = [...new Set([...EVERY_PROP, ...set.props, ...more])]
  try {
    const [skins, models] = await Promise.all([
      Promise.all(ids.map((id) => surface(id, low, low || !(id === set.wall || id === set.floor || id === 'glyph-relief-band'), releases))),
      Promise.all(wanted.map((id) => prop(id, low, releases))),
    ])
    const surfaces = Object.fromEntries(ids.map((id, i) => [id, skins[i]]))
    const stones: DepthAssets['stones'] = {}
    wanted.forEach((id, i) => models[i].stones && (stones[id] = models[i].stones))
    return { wall: surfaces[set.wall], floor: surfaces[set.floor], surfaces, props: Object.fromEntries(wanted.map((id, i) => [id, models[i].whole])), stones, dispose }
  } catch (e) {
    dispose()
    throw e
  }
}

/** One InstancedMesh per part; `at` places the prop, the quantisation transform is folded in here. */
export function propInstances(parts: readonly PropPart[], at: readonly T.Matrix4[]) {
  const m = new T.Matrix4()
  return parts.map(({ name, geometry, material, matrix }) => {
    const mesh = new T.InstancedMesh(geometry, material, at.length)
    mesh.name = name
    at.forEach((place, i) => mesh.setMatrixAt(i, m.multiplyMatrices(place, matrix)))
    mesh.computeBoundingSphere()
    return mesh
  })
}
