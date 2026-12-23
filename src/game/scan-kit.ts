// 0.28 Scanned rock and dead wood (public/props/scan, CC0): each scan is baked into one geometry in a unit frame
// (long half-width 1) so it instances through grove() with the same positions and seeds as the blob boulders.
import { MeshoptSimplifier } from 'meshoptimizer/meshopt_simplifier.module.js'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Scatter } from './foliage'
import { clamp, dist, rand, road, temple, type Point, type Site } from './world'

export const SCANS = [
  'rock_face_01', 'rock_face_02', 'namaqualand_boulder_02', 'rock_moss_set_01',
  'dead_tree_trunk', 'dead_tree_trunk_02', 'tree_stump_01', 'root_cluster_01',
] as const
export type ScanName = (typeof SCANS)[number]
export type Scan = { geometry: T.BufferGeometry; material: T.MeshStandardMaterial }
export type ScanSpots = Record<ScanName, Scatter[]>
export const scanSpots = () => Object.fromEntries(SCANS.map((n) => [n, [] as Scatter[]])) as ScanSpots

const wood = (n: ScanName) => !n.includes('rock') && !n.includes('boulder')

/** Keeps about `keep` of the triangles (silhouette and UV seams stay, fine relief lives in the normal map).
 *  A rock is drawn three times a frame: camera, shadow and sea mirror. */
export function lighten(geometry: T.BufferGeometry, keep: number, flags?: 'LockBorder'[]) {
  const cut = () => {
    const index = new Uint32Array(geometry.index!.array)
    const [out] = MeshoptSimplifier.simplify(index, geometry.getAttribute('position').array as Float32Array,
      geometry.getAttribute('position').itemSize, Math.floor((index.length * keep) / 3) * 3, 0.05, flags)
    geometry.setIndex(new T.BufferAttribute(out, 1))
  }
  // at once when the simplifier is up (island builds batch the geometry right after), else as soon as it is
  if (ready) cut()
  else void MeshoptSimplifier.ready.then(cut)
}
let ready = false
void MeshoptSimplifier.ready.then(() => (ready = true))

export function bakeScan(source: T.Object3D, name: ScanName): Scan {
  source.updateMatrixWorld(true)
  const parts: T.BufferGeometry[] = []
  let material!: T.MeshStandardMaterial
  source.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    material = o.material
    const g = new T.BufferGeometry()
    // quantized attributes cannot take a matrix in place: read them out as floats first
    for (const key of ['position', 'normal', 'uv']) {
      const a = o.geometry.getAttribute(key), out = new Float32Array(a.count * a.itemSize)
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k)
      g.setAttribute(key, new T.BufferAttribute(out, a.itemSize))
    }
    g.setIndex(o.geometry.index!.clone())
    g.applyMatrix4(o.matrixWorld)
    parts.push(g)
  })
  const geometry = mergeGeometries(parts)!
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  geometry.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2)
  let w = (max.x - min.x) / 2, d = (max.z - min.z) / 2
  if (d > w) { geometry.rotateY(Math.PI / 2); [w, d] = [d, w] }
  const s = 1 / w
  if (wood(name)) {
    geometry.scale(s, s, s).translate(0, -0.05, 0)
  } else {
    // rounder in plan than the scan, so the one collision circle of a boulder still fits it at any yaw
    const sz = clamp(d / w, 0.72, 1) / d, sy = Math.sqrt(s * sz), high = (max.y - min.y) * sy
    geometry.scale(s, sy, sz).translate(0, 0.28 - high * 0.18, 0) // y 0.28 is where a boulder's ground is
  }
  if (name === 'root_cluster_01') material.color.setRGB(0.6, 0.68, 0.62) // the scan's red earth shouts on jungle grass
  geometry.computeBoundingSphere()
  geometry.userData.sharedAsset = true
  // the scree set is 10 000 triangles of pebbles
  lighten(geometry, name === 'rock_moss_set_01' ? 0.25 : wood(name) ? 0.5 : 0.24)
  material.side = T.DoubleSide // photoscans are open shells
  return { geometry, material }
}

/** Which scan stands in for a big boulder: from its place, so no random stream moves */
export function boulderScan(p: Point, volcano: boolean): ScanName {
  const h = Math.abs(Math.floor(p.x * 7.31 + p.z * 3.17)) % 10
  return h < (volcano ? 6 : 4) ? 'namaqualand_boulder_02' : h < 7 ? 'rock_face_02' : 'rock_face_01'
}

type Ground = {
  bare: (p: Point, a: Site) => number
  /** Far enough from roads, paths, wild sites, markers, the village and the temple, and nothing standing there */
  free: (p: Point, r: number, clear: number) => boolean
  mark: (p: Point, r: number, h: number, k?: undefined, solid?: boolean) => unknown
}

/** Cliff faces with scree on steep slopes, driftwood on the shore, logs, stumps and roots inland. Its own random stream. */
export function wildScans(a: Site, spots: ScanSpots, { bare, free, mark }: Ground) {
  const rng = rand(9127 + a.id * 131), main = a.id < 8, part = main ? 1 : 0.2, volcano = a.id === 6
  const roll = (n: number, cap: number, place: (p: Point, h: number) => boolean) => {
    for (let k = 0, got = 0; k < n * part && got < cap * part; k++) {
      const p = { x: a.x + (rng() * 2 - 1) * a.rx * 1.08, z: a.z + (rng() * 2 - 1) * a.rz * 1.08 }
      if (main && dist(p, temple(a.id)) < 30) continue
      if (place(p, bare(p, a))) got++
    }
  }
  const put = (n: ScanName, p: Point, y: number, scale: number, yaw: number, light = 0.9 + rng() * 0.3) =>
    spots[n].push({ x: p.x, z: p.z, y, scale, yaw, light })
  let faces = 0
  roll(5000, 44, (p, h) => {
    if (h < 1.2) return false
    const gx = bare({ x: p.x + 2, z: p.z }, a) - bare({ x: p.x - 2, z: p.z }, a),
      gz = bare({ x: p.x, z: p.z + 2 }, a) - bare({ x: p.x, z: p.z - 2 }, a), steep = Math.hypot(gx, gz)
    const size = 2.5 + rng() * 1.6
    if (steep < 2.2 || !free(p, size, 12)) return false
    const down = { x: -gx / steep, z: -gz / steep }
    put(rng() < 0.5 ? 'rock_face_01' : 'rock_face_02', p, h - size * 0.3 - Math.min(1.4, steep * 0.3), size, Math.atan2(down.x, down.z))
    mark(p, size * 0.72, size, undefined, true)
    if (faces++ % 2 === 0) {
      const q = { x: p.x + down.x * size * 1.15, z: p.z + down.z * size * 1.15 }
      put('rock_moss_set_01', q, bare(q, a) - 0.4, size * 0.6, rng() * 6.28)
    }
    return true
  })
  // a log that can be jumped: two small circles along it
  const lay = (p: Point, size: number, yaw: number) => {
    for (const s of [-0.55, 0, 0.55]) mark({ x: p.x + Math.cos(yaw) * size * s, z: p.z - Math.sin(yaw) * size * s }, size * 0.22, size * 0.25)
  }
  roll(2400, 24, (p, h) => {
    if (h < 0.45 || h > 2.1 || !free(p, 2, 6)) return false
    const size = 1.4 + rng() * 1.1, yaw = rng() * 6.28
    put('dead_tree_trunk', p, h - 0.06, size, yaw, 4.5) // bleached: driftwood, not a fallen trunk
    lay(p, size, yaw)
    return true
  })
  const inland = (n: ScanName, cap: number, lo: number, span: number, fit?: (p: Point, size: number, yaw: number) => void) =>
    roll(1500, cap, (p, h) => {
      const size = lo + rng() * span
      if (h < 2.6 || (volcano && h > 45) || road(a, p.x - a.x, p.z - a.z) < 4 || !free(p, size, 4)) return false
      const yaw = rng() * 6.28
      put(n, p, h - 0.08, size, yaw)
      fit?.(p, size, yaw)
      return true
    })
  inland('dead_tree_trunk_02', 26, 1.5, 1, lay)
  inland('tree_stump_01', 30, 0.7, 0.6, (p, size) => mark(p, size * 0.5, size * 0.6))
  if (!volcano) inland('root_cluster_01', 30, 0.9, 0.9)
}
