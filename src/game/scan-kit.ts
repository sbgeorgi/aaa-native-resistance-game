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

/** Shore stone instead of tan clay: cooler grey with close-up grain, moss on the shoulders, a dark wet foot. Ceniza's clones stay bare. */
export function dressStone<M extends T.MeshStandardMaterial>(m: M, ground = 0.28) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey()
  m.onBeforeCompile = (s, renderer) => {
    before.call(m, s, renderer)
    const hook = '#include <roughnessmap_fragment>'
    if (!s.fragmentShader.includes(hook) || !s.vertexShader.includes('#include <project_vertex>')) return console.error('stone shader chunk missing')
    const vary = 'varying vec3 rockAt; varying float rockUp; varying float rockFoot;\n'
    s.vertexShader = vary + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 rockP = vec4(transformed, 1.0); vec3 rockN = objectNormal;
      #ifdef USE_INSTANCING
        rockP = instanceMatrix * rockP; rockN = mat3(instanceMatrix) * rockN;
      #endif
      rockAt = (modelMatrix * rockP).xyz; rockUp = normalize(mat3(modelMatrix) * rockN).y; rockFoot = transformed.y;`)
    s.fragmentShader = vary + `float rockNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        float n = dot(i, vec3(1.0, 57.0, 113.0));
        vec4 a = fract(sin(vec4(n, n + 1.0, n + 57.0, n + 58.0)) * 43758.5453), b = fract(sin(vec4(n + 113.0, n + 114.0, n + 170.0, n + 171.0)) * 43758.5453);
        vec4 c = mix(a, b, f.z); vec2 d = mix(c.xz, c.yw, f.x); return mix(d.x, d.y, f.y);
      }\n` + s.fragmentShader.replace(hook, `
      float r1 = rockNoise(rockAt * 0.85), r2 = rockNoise(rockAt * 3.1), r3 = rockNoise(rockAt * 13.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.93, 0.97, 1.0), 0.6);
      #ifdef USE_MAP
        // the same scan six times smaller: pits and grain the big picture cannot hold
        float fine = dot(texture2D(map, vMapUv * 6.0).rgb, vec3(0.333)) / max(0.02, dot(textureLod(map, vec2(0.5), 12.0).rgb, vec3(0.333)));
        diffuseColor.rgb *= clamp(mix(1.0, fine, 0.6), 0.5, 1.6);
      #endif
      diffuseColor.rgb *= (0.72 + 0.56 * r1) * (0.84 + 0.32 * r3);
      float wetFoot = max(1.0 - smoothstep(${(ground + 0.02).toFixed(2)}, ${(ground + 0.34).toFixed(2)}, rockFoot + (r2 - 0.5) * 0.3), 1.0 - smoothstep(0.1, 1.15, rockAt.y + (r1 - 0.5) * 0.7));
      float moss = smoothstep(0.55, 0.76, rockUp * 0.72 + (r1 - 0.5) * 0.8 + (r2 - 0.5) * 0.45 + 0.05) * smoothstep(0.8, 1.7, rockAt.y) * (1.0 - wetFoot * 0.7);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.40, 0.39, 0.34), wetFoot);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.022, 0.040, 0.008), vec3(0.135, 0.175, 0.030), r3 * 0.6 + r2 * 0.4), moss * 0.94);
      ${hook}
      roughnessFactor = mix(mix(roughnessFactor, 0.26, wetFoot * 0.85), 0.96, moss);`)
  }
  m.customProgramCacheKey = () => `shore-stone-1|${ground}|${key}`
  return m
}

/** A rock face is scanned from its front only: from behind it is a leaning sheet with nothing under it. It gets a back, the same sheet stood upright
 *  under its upper rim, and sides from rim to rim: what stops a body there is then also seen, and it stays on the ground it had */
function closeBack(geometry: T.BufferGeometry) {
  const p = geometry.getAttribute('position'), n = p.count, index = geometry.index!.array, back = geometry.clone(), q = back.getAttribute('position')
  const edge = Array.from({ length: 22 }, () => 9), at = (v: number) => clamp((p.getX(v) + 1) * 10, 0, 20) // how far back the stone goes, every tenth along it
  let y0 = 0, z0 = 0, yy = 0, yz = 0
  for (let v = 0; v < n; v++) { for (const k of [Math.floor(at(v)), Math.ceil(at(v))]) edge[k] = Math.min(edge[k], p.getZ(v)); y0 += p.getY(v) / n; z0 += p.getZ(v) / n }
  for (let v = 0; v < n; v++) { yy += (p.getY(v) - y0) ** 2; yz += (p.getY(v) - y0) * (p.getZ(v) - z0) }
  // upright: only what stands out of the leaning plane is kept of its depth
  for (let v = 0; v < n; v++) {
    const k = Math.floor(at(v)), far = edge[k] + (edge[k + 1] - edge[k]) * (at(v) - k)
    q.setZ(v, far + Math.max(0, 0.03 - 0.25 * (p.getZ(v) - z0 - (yz / yy) * (p.getY(v) - y0))))
  }
  back.setIndex([...index].reverse()).computeVertexNormals()
  const first = new Map<string, number>(), same = Array.from({ length: n }, (_, v) => { const key = `${p.getX(v)},${p.getY(v)},${p.getZ(v)}`; return first.get(key) ?? (first.set(key, v), v) }) // seams hold a point twice
  const all = [...index, ...Array.from(back.index!.array, (v) => v + n)], edges = new Set<number>()
  const next = (k: number) => index[k - (k % 3) + ((k + 1) % 3)]
  for (let k = 0; k < index.length; k++) edges.add(same[index[k]] * n + same[next(k)])
  for (let k = 0; k < index.length; k++) {
    const a = index[k], b = next(k)
    if (!edges.has(same[b] * n + same[a])) all.push(b, a, a + n, b, a + n, b + n) // an edge of one triangle only: the rim
  }
  const whole = mergeGeometries([geometry, back])!
  geometry.copy(whole).setIndex(all)
}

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
  if (name.startsWith('rock_face')) closeBack(geometry)
  if (name === 'root_cluster_01') material.color.setRGB(0.6, 0.68, 0.62) // the scan's red earth shouts on jungle grass
  if (!wood(name)) dressStone(material)
  geometry.computeBoundingSphere()
  geometry.userData.sharedAsset = true
  // the scree set is 10 000 triangles of pebbles
  lighten(geometry, name === 'rock_moss_set_01' ? 0.25 : wood(name) ? 0.5 : name.startsWith('rock_face') ? 0.15 : 0.24)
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

/** Where the three circles of a lying log stand */
export const logEnds = (p: Point, size: number, yaw: number) => [-0.55, 0, 0.55].map((s) => ({ x: p.x + Math.cos(yaw) * size * s, z: p.z - Math.sin(yaw) * size * s }))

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
    for (const q of logEnds(p, size, yaw)) mark(q, size * 0.22, size * 0.25)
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
