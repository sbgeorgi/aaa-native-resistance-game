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
    props: ['loot-saint-statue', 'loot-bust', 'loot-goblets', 'loot-candelabra', 'flame-lion', 'inv-chandelier', 'inv-gate', 'inv-door', 'inv-cannon', 'rack-estoc', 'rack-shield', 'rack-mace', 'rack-hammer'],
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

function prop(id: string, low: boolean, releases: (() => void)[]) {
  const cap = !low && BIG.test(id) ? 512 : 256
  // the fragment never reaches the server: it only keys the cache by size
  const url = `${'/depths/props/'}${id}.glb#${cap}`
  return hold(url, async () => {
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)
    scene.updateMatrixWorld(true)
    markShared(scene)
    const parts: PropPart[] = []
    scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const material = o.material as T.Material
      for (const v of Object.values(material)) if (v instanceof T.Texture) markShared(v)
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
