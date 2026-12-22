// 0.28 The way to a temple: a paved road from the harbor side, paired markers, two lore steles, a blessing shrine,
// two fire pits that light at dusk and scanned cliffs behind the lintel. Positions of steles and shrine are in places.ts.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { glowTexture, type Assets } from './assets'
import { dressCourtProp } from './sanctum'
import { shrineSpot, steleSpots } from './places'
import type { ScanSpots } from './scan-kit'
import { digSite, rand, type Point, type Site } from './world'

/** Ground the approach keeps clear of palms, boulders and trees (the story's temple facade is behind it) */
export function approachCuts(i: number): (Point & { r: number })[] {
  const d = digSite(i)
  return [0, -7, -14, -21, -27].map((z) => ({ x: d.x, z: d.z + z, r: 6.5 }))
}

// the court's brazier and stele in their stone and bronze, once for all islands
const kept = new WeakMap<Assets['court'], Assets['court'] & { marker: T.Object3D }>()
function courtOf(assets: Assets) {
  let court = kept.get(assets.court)
  if (!court) {
    const dress = (source: T.Group) => {
      const group = dressCourtProp(source, assets.textures as unknown as Record<string, T.Texture>)
      group.traverse((o) => { if (o instanceof T.Mesh) o.geometry.userData.sharedAsset = true })
      return group
    }
    const stele = dress(assets.court.stele)
    // weathered: the court's pale stone reads as a signpost out in the daylight
    stele.traverse((o) => { if (o instanceof T.Mesh && o.name === 'CourtStone') (o.material as T.MeshStandardMaterial).color.multiplyScalar(0.62) })
    // the road markers go without the gold glyphs, three quarters of a stele's triangles
    const marker = stele.clone(), gold = marker.getObjectByName('CourtGold')
    if (gold) marker.remove(gold)
    kept.set(assets.court, (court = { brazier: dress(assets.court.brazier), stele, marker }))
  }
  return court
}
let worn: T.Material | undefined
let halo: T.Texture | undefined

type Ctx = {
  assets: Assets
  stone: T.Material
  y: (p: Point) => number
  busy: (p: Point, r: number) => boolean
  mark: (p: Point, r: number, h: number, k?: undefined, solid?: boolean) => unknown
  scans?: ScanSpots
}

/** still: merged with the hill's props; live: what glows or turns */
export function templeApproach(still: T.Object3D, live: T.Object3D, a: Site, { assets, stone, y, busy, mark, scans }: Ctx) {
  const i = a.id, d = digSite(i), at = (x: number, z: number) => ({ x: d.x + x, z: d.z + z }), rng = rand(6007 + i * 17)
  const put = (source: T.Object3D, p: Point, yaw = 0, size = 1, dy = 0, lean = 0) => {
    const o = source.clone()
    // the lowest corner of its foot, so nothing hangs in the air on a slope
    o.position.set(p.x, Math.min(...[-0.6, 0.6].flatMap((e) => [y({ x: p.x + e, z: p.z }), y({ x: p.x, z: p.z + e })])) + dy, p.z)
    o.rotation.set(0, yaw, lean)
    o.scale.multiplyScalar(size)
    still.add(o)
    return o
  }
  // flagstones, from the lintel out to where the road begins, each vertex laid on the ground so none sinks into a slope
  const slabs: T.BufferGeometry[] = []
  for (let z = -1.5; z > -27; z -= 1.18)
    for (let x = -1.2; x <= 1.2; x += 1.2) {
      if (rng() < 0.04 + Math.max(0, -z - 16) * 0.035) continue // broken up toward the far end
      const p = at(x + (rng() - 0.5) * 0.16, z + (rng() - 0.5) * 0.16)
      const g = new T.BoxGeometry(1.18, 0.14, 1.15, 3, 1, 3).rotateY((rng() - 0.5) * 0.08).translate(p.x, -0.03, p.z)
      const v = g.attributes.position
      for (let k = 0; k < v.count; k++) v.setY(k, v.getY(k) + y({ x: v.getX(k), z: v.getZ(k) }))
      g.setAttribute('color', new T.BufferAttribute(new Float32Array(v.count * 3).fill(0.82 + rng() * 0.22), 3))
      g.computeVertexNormals()
      slabs.push(g)
    }
  if (!worn) { const m = (worn = stone.clone()) as T.MeshStandardMaterial; m.color.setHex(0xf2e2bd); m.vertexColors = true }
  const paving = new T.Mesh(mergeGeometries(slabs)!, worn)
  for (const g of slabs) g.dispose()
  paving.receiveShadow = true
  still.add(paving)

  // marker pairs, one in three leaning
  let n = 0
  const court = courtOf(assets)
  for (const z of [-17, -22, -27])
    for (const side of [-1, 1]) {
      const p = at(side * 3.7, z)
      if (busy(p, 0.6)) continue
      put(court.marker, p, (side * -Math.PI) / 2, 0.66, -0.15, n++ % 3 === 2 ? side * 0.16 : 0)
      mark(p, 0.55, 3, undefined, true)
    }
  for (const p of steleSpots(i)) {
    put(court.stele, p, Math.PI, 1, -0.05)
    mark(p, 0.6, 3, undefined, true)
  }
  // the shrine: a squat stele with a turquoise heart that turns
  const shrine = shrineSpot(i)
  put(court.stele, shrine, Math.PI, 0.55, -0.05)
  mark(shrine, 0.45, 1.6, undefined, true)
  const gem = new T.Mesh(new T.OctahedronGeometry(0.28), new T.MeshStandardMaterial({ color: 0x8ff5e4, emissive: 0x25c9b4, emissiveIntensity: 1.6, roughness: 0.25 }))
  gem.position.set(shrine.x, y(shrine) + 2.25, shrine.z)
  live.add(gem)

  halo ??= glowTexture()
  const additive = { map: halo, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0, fog: false } as const
  const flameGlow = new T.SpriteMaterial({ ...additive, color: 0xff8a30 }),
    pool = new T.MeshBasicMaterial({ ...additive, color: 0xff7020, polygonOffset: true, polygonOffsetFactor: -2 }),
    doorway = new T.MeshBasicMaterial({ ...additive, color: 0x2fd6bf, side: T.DoubleSide })
  const sprite = (p: Point, up: number, size: number, material: T.SpriteMaterial) => {
    const s = new T.Sprite(material)
    s.position.set(p.x, y(p) + up, p.z)
    s.scale.setScalar(size)
    live.add(s)
  }
  const brazier = court.brazier, flame = (brazier.getObjectByName('CourtFlame') as T.Mesh | undefined)?.material as T.Material | undefined
  for (const side of [-1, 1]) {
    const p = at(side * 3.5, -6)
    if (busy(p, 0.6)) continue
    put(brazier, p, side)
    mark(p, 0.58, 2.2, undefined, true)
    sprite(p, 2.35, 3.2, flameGlow)
    // firelight on the ground, without a light: a lit point light here would recompile every material
    const lit = new T.Mesh(new T.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), pool)
    lit.position.set(p.x, y(p) + 0.2, p.z)
    live.add(lit)
  }
  // the mouth breathes a little of the sea's light
  const glow = new T.Mesh(new T.PlaneGeometry(4.4, 5.6), doorway)
  glow.position.set(d.x, y(d) + 2.1, d.z + 0.25)
  live.add(glow)

  if (scans)
    for (const side of [-1, 1]) {
      // two tiers of cliff either side of the lintel
      for (const [x, z, size] of [[9, 2.5, 4.2], [13.5, -1.5, 3.2]] as const) {
        const p = at(side * x, z)
        if (busy(p, size * 0.6)) continue
        // the lowest corner again: a cliff sized from its centre alone hangs over the downhill side
        const foot = Math.min(y(p), ...[-0.7, 0.7].flatMap((e) => [y({ x: p.x + e * size, z: p.z }), y({ x: p.x, z: p.z + e * size })]))
        scans[side < 0 ? 'rock_face_01' : 'rock_face_02'].push({ ...p, y: foot - size * 0.15, yaw: Math.PI - side * 0.35, scale: size, light: 1.1, reach: 140 })
        mark(p, size * 0.72, size, undefined, true)
      }
    }

  return {
    /** dusk: 0 by day, 1 at night */
    update(dusk: number, t: number) {
      flameGlow.opacity = dusk * (0.75 + 0.08 * Math.sin(t * 13.1))
      pool.opacity = dusk * (0.42 + 0.05 * Math.sin(t * 9.7))
      doorway.opacity = 0.07 + dusk * 0.5
      if (flame) flame.visible = dusk > 0.15
      gem.rotation.y = t * 0.8
    },
  }
}
