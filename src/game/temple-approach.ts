// 0.28 The way to a temple: a paved road from the harbor side, paired markers, two lore steles, a blessing shrine,
// two fire pits that light at dusk and scanned cliffs behind the lintel. Positions of steles and shrine are in places.ts.
import * as T from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { glowTexture, type Assets } from './assets'
import { flame } from './flame'
import { dressCourtProp } from './sanctum'
import { DEPTH_THEMES } from './depths/themes'
import { shrineSpot, steleSpots } from './places'
import { lighten, type ScanSpots } from './scan-kit'
import { height, shape } from './shapes'
import { stoneForm } from './moulds'
import { part, rock } from './solids'
import type { Barrier } from './simulation'
import { digSite, islands, rand, roadX, smooth, type Point, type Site } from './world'

/** The wild pyramid (village.ts: model temple, its stair front 11.6 model units out, its lowest tread 0.044 over the base) stands on
 * a slope that can fall away under one side of that stair: there steeper steps carry it on down until they meet the ground. null where not needed */
export function stairFoot(t: Point, y: number, yaw: number, size: number, ground: (p: Point) => number, stone: T.Material) {
  // K: metres down a metre out, steeper than the slope. The steps set in a little proud (top): a body .34 from the old stair's face has to
  // stand within a STEP (.42) under it, and .34 m down these steps is .46
  const front = 11.6 * size, top = y + 0.044 * size + 0.06, half = 1.7 * size, K = 1.35, c = Math.cos(yaw), s = Math.sin(yaw)
  const at = (u: number, v: number) => ({ x: t.x + u * c + v * s, z: t.z + v * c - u * s })
  let low = top
  /** How far the steps, d metres out, stand over the lowest ground across their width */
  const gap = (d: number) => {
    let most = -99
    for (let n = -4; n <= 4; n++) { const g = ground(at((half * n) / 4, front + d)); low = Math.min(low, g); most = Math.max(most, top - K * d - g) }
    return most
  }
  if (gap(0) <= 0.3) return null
  let d = 0.2
  while (d < 10 && gap(d) > 0.2) d += 0.2
  const lo = Math.min(low, top - K * d) - 0.4, mid = at(0, front + d / 2)
  const solid = part(mid.x, mid.z, half, d / 2, 0, yaw, lo, top - (K * d) / 2, true)
  solid.tilt = -K
  const n = Math.ceil((d * K) / 0.3), tread = d / n, steps: T.BufferGeometry[] = []
  for (let i = 0; i < n; i++) {
    const hi = top - K * (i + 0.5) * tread, g = new T.BoxGeometry(half * 2, hi - lo, tread).translate(0, (hi + lo) / 2, front + (i + 0.5) * tread)
    const p = g.attributes.position, uv = g.attributes.uv, up = g.attributes.normal
    for (let k = 0; k < p.count; k++) uv.setXY(k, (Math.abs(up.getX(k)) > 0.5 ? p.getZ(k) : p.getX(k)) / 2, (Math.abs(up.getY(k)) > 0.5 ? p.getZ(k) : p.getY(k)) / 2)
    steps.push(g.rotateY(yaw).translate(t.x, 0, t.z))
  }
  const mesh = new T.Mesh(mergeGeometries(steps)!, stone)
  for (const g of steps) g.dispose()
  mesh.castShadow = mesh.receiveShadow = true
  const barrier: Barrier = { x: mid.x, z: mid.z, r: Math.hypot(half, d / 2), h: top, parts: [solid] }
  return { mesh, barrier }
}

/** East of the door's line, z metres out from it (negative): the flagstones leave the door straight and swing out to
 * meet the worn road where it wanders. Island 0's dig is nowhere near the end of its road: straight there. */
export function pavingBend(i: number, z: number) {
  const a = islands[i], d = digSite(i)
  return i ? (a.x + roadX(a, d.z + z - a.z + a.rz) - d.x) * smooth(12, 27, -z) : 0
}

/** Ground the approach keeps clear of palms, boulders and trees (the story's temple facade is behind it) */
export function approachCuts(i: number): (Point & { r: number })[] {
  const d = digSite(i)
  const way = [0, -7, -14, -21, -27].map((z) => ({ x: d.x + pavingBend(i, z), z: d.z + z, r: 6.5 }))
  return [...way, ...[-1, 1].map((s) => ({ x: d.x + s * 7.8, z: d.z - 3.5, r: 3 }))] // no tree over a mouth silhouette
}

/** Over the flagstones: nothing green grows here (the approach's cut circles are too few and too small for tufts) */
export function onPaving(i: number, p: Point) {
  const d = digSite(i)
  return p.z > d.z - 28 && p.z < d.z && Math.abs(p.x - d.x - pavingBend(i, p.z - d.z)) < 2.4
}

// the court's brazier and stele in their stone and bronze, once for all islands
const kept = new WeakMap<Assets['court'], Assets['court'] & { marker: T.Object3D }>()
function courtOf(assets: Assets) {
  let court = kept.get(assets.court)
  if (!court) {
    const dress = (source: T.Group) => {
      const group = dressCourtProp(source, assets.textures as unknown as Record<string, T.Texture>)
      // only the stone body casts: the gold, bronze and embers sit on it and their shadows cost more than they show
      group.traverse((o) => { if (o instanceof T.Mesh) { o.geometry.userData.sharedAsset = true; o.castShadow = o.name === 'CourtStone' } })
      return group
    }
    const stele = dress(assets.court.stele), brazier = dress(assets.court.brazier)
    brazier.getObjectByName('CourtFlame')?.removeFromParent() // each island lights its own colour below
    // out here these are passed, not studied: under half the triangles (the temple's own copies stay whole)
    for (const prop of [stele, brazier]) prop.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      o.geometry = mergeVertices(o.geometry)
      o.geometry.userData.sharedAsset = true
      lighten(o.geometry, 0.35)
    })
    // weathered: the court's pale stone reads as a signpost, and the brazier's foot as a traffic cone, out in the daylight
    for (const prop of [stele, brazier]) prop.traverse((o) => { if (o instanceof T.Mesh && o.name === 'CourtStone') (o.material as T.MeshStandardMaterial).color.multiplyScalar(0.62) })
    // the court's gold bars read as lit windows here, and they are three quarters of a stele's triangles
    const gold = stele.getObjectByName('CourtGold')
    if (gold) stele.remove(gold)
    const marker = stele.clone()
    kept.set(assets.court, (court = { brazier, stele, marker }))
  }
  return court
}
let worn: T.Material | undefined
let halo: T.Texture | undefined

// What tells the eight mouths apart: each temple's accent (depths/themes), a glyph on its steles and its own pair of
// silhouettes. One set of materials an island, kept: a second build of the island adds none
type Look = { fire: T.Mesh; ember?: T.MeshStandardMaterial; glow: T.MeshStandardMaterial }
const looks = new Map<number, Look>()
function lookOf(i: number, brazier: T.Object3D): Look {
  let look = looks.get(i)
  if (!look) {
    const accent = DEPTH_THEMES[i].accent
    const tinted = (name: string, k: number) => {
      const m = ((brazier.getObjectByName(name) as T.Mesh | undefined)?.material as T.MeshStandardMaterial | undefined)?.clone()
      m?.color.setHex(accent).multiplyScalar(k)
      m?.emissive.setHex(accent)
      return m
    }
    const glow = new T.MeshStandardMaterial({ color: new T.Color(accent).multiplyScalar(0.4), emissive: accent, emissiveIntensity: 0.35, roughness: 0.5 })
    const ember = tinted('CourtEmber', 0.15)
    ember?.emissive.setHex(0xff5412).lerp(new T.Color(accent), 0.3) // coals burn warm; the flame carries the temple's colour
    const fire = flame(new T.Vector3(), 0.85, 1.3, 1, accent)
    fire.geometry.userData.sharedAsset = (fire.material as T.Material).userData.sharedAsset = true
    looks.set(i, (look = { fire, ember, glow }))
  }
  return look
}
// salt crystals: tinted by vertex, glassy, and lit along their edges as if light passed through (no sorted transparency)
const salt = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, flatShading: true })
salt.onBeforeCompile = (shader) => {
  shader.vertexShader = 'varying vec3 vSalt;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSalt = position;')
  // cloudy and grainy, so it sits among the textured rocks and does not read as flat plastic
  shader.fragmentShader = `varying vec3 vSalt;
float saltHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float saltNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(saltHash(i), saltHash(i + vec3(1, 0, 0)), f.x), mix(saltHash(i + vec3(0, 1, 0)), saltHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(saltHash(i + vec3(0, 0, 1)), saltHash(i + vec3(1, 0, 1)), f.x), mix(saltHash(i + vec3(0, 1, 1)), saltHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb *= 0.62 + 0.5 * saltNoise(vSalt * vec3(4.0, 2.2, 4.0)) + 0.34 * saltNoise(vSalt * 19.0);`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vColor.rgb * (0.02 + 0.16 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0));`)
}
salt.customProgramCacheKey = () => 'salt-crystal'
/** Halite breaks into cubes: a tumbled block of it for the foot of the crystals */
function block(size: number, turn: number) {
  const g = new T.BoxGeometry(size, size, size).toNonIndexed(), colors = new Float32Array(g.attributes.position.count * 3), c = new T.Color()
  for (let k = 0; k < colors.length / 3; k++) c.setHex(0x9a807a).multiplyScalar([0.8, 0.55, 1.15, 0.45, 0.95, 0.68][Math.floor(k / 6)]).toArray(colors, k * 3)
  g.setAttribute('color', new T.BufferAttribute(colors, 3))
  return g.rotateY(turn).rotateZ(turn * 0.37)
}
// basalt and old iron (Ash, Iron Vault)
const dark = new T.MeshStandardMaterial({ color: 0x332c2e, roughness: 0.55, metalness: 0.35, flatShading: true })

/** The spiral cut into a stele's face, over the panel the gold bars sat on */
let spiral: T.BufferGeometry | undefined
function glyphGeometry() {
  const curve = new T.CatmullRomCurve3(Array.from({ length: 25 }, (_, k) => {
    const a = (k / 24) * Math.PI * 5, r = 0.03 + (k / 24) * 0.17
    return new T.Vector3(Math.cos(a) * r, 0.2 + Math.sin(a) * r, 0)
  }))
  const parts: T.BufferGeometry[] = [new T.TubeGeometry(curve, 48, 0.022, 4)]
  for (const y of [-0.12, -0.3]) parts.push(new T.TorusGeometry(y < -0.2 ? 0.05 : 0.08, 0.02, 4, 10).translate(0, y, 0))
  const g = mergeGeometries(parts)!.scale(1, 1, 0.45).translate(0, 1.42, 0.262)
  parts.forEach((p) => p.dispose())
  g.userData.sharedAsset = true
  return g
}

/** An uneven six-sided crystal with an off-centre point: rock-brown at the root, chalky rose salt at the tip, a shade a face */
function crystal(r: number, h: number, seed: number) {
  const rng = rand(seed), sixth = Math.PI / 3, top = h + r * 2.2
  const sides = Array.from({ length: 6 }, () => 0.72 + rng() * 0.5), shades = [1.15, 0.62, 0.92, 0.5, 1.05, 0.74]
  const chips = Array.from({ length: 30 }, () => 0.9 + rng() * 0.2) // six corners on five rings: broken, not turned, faces
  const parts = [new T.CylinderGeometry(r * 0.86, r, h, 6, 4, true).translate(0, h / 2, 0), new T.ConeGeometry(r * 0.86, r * 2.2, 6, 1, true).translate(0, h + r * 1.1, 0)]
  const whole = mergeGeometries(parts)!, g = whole.toNonIndexed()
  for (const part of [...parts, whole]) part.dispose()
  const v = g.attributes.position, colors = new Float32Array(v.count * 3), c = new T.Color()
  const root = new T.Color(0x4a3430), waist = new T.Color(0xa07a74), tip = new T.Color(0xd6c3b4), turn = Math.floor(rng() * 6)
  for (let k = 0; k < v.count; k += 3) {
    const face = Math.atan2(v.getX(k) + v.getX(k + 1) + v.getX(k + 2), v.getZ(k) + v.getZ(k + 1) + v.getZ(k + 2))
    const shade = shades[(Math.floor(face / sixth) + 6 + turn) % 6]
    for (let n = k; n < k + 3; n++) {
      const t = Math.min(1, v.getY(n) / top)
      if (t < 0.5) c.lerpColors(root, waist, t * 2); else c.lerpColors(waist, tip, t * 2 - 1)
      c.multiplyScalar(shade * (Math.round((v.getY(n) / h) * 4) % 2 ? 0.7 : 1)).toArray(colors, n * 3) // layered like rock salt
    }
  }
  // the corners move after the colours are picked, so both halves of a face keep one shade
  for (let n = 0; n < v.count; n++) {
    const x = v.getX(n), z = v.getZ(n)
    if (Math.hypot(x, z) < 1e-4) { v.setX(n, r * 0.4); continue } // the point leans off centre
    const k = (Math.round(Math.atan2(x, z) / sixth) + 6) % 6, s = sides[k] * chips[k * 5 + Math.min(4, Math.round((v.getY(n) / h) * 4))]
    v.setXYZ(n, x * s, v.getY(n), z * s)
  }
  g.setAttribute('color', new T.BufferAttribute(colors, 3))
  g.computeVertexNormals()
  return g
}

/** One temple's silhouette, 5 to 6 m, as stone, dark and glowing parts; stood twice, either side of the mouth */
function crest(i: number) {
  const parts = { stone: [] as T.BufferGeometry[], dark: [] as T.BufferGeometry[], salt: [] as T.BufferGeometry[], glow: [] as T.BufferGeometry[] }
  const add = (m: keyof typeof parts, g: T.BufferGeometry, x = 0, y = 0, z = 0) => {
    parts[m].push((g.index ? g.toNonIndexed() : g).translate(x, y, z))
  }
  const cyl = (top: number, bottom: number, h: number, sides = 8) => new T.CylinderGeometry(top, bottom, h, sides)
  const ring = (r: number, tube: number) => new T.TorusGeometry(r, tube, 5, 20)
  const post = (r: number, h: number) => {
    add('stone', cyl(r * 1.5, r * 1.7, 0.4), 0, 0.2)
    add('stone', cyl(r * 0.75, r, h), 0, h / 2)
  }
  if (i === 0) { // Dawn: a rayed sun
    post(0.42, 4.1)
    add('stone', ring(0.95, 0.17), 0, 5.2)
    add('glow', cyl(0.62, 0.62, 0.16, 16).rotateX(Math.PI / 2), 0, 5.2)
    for (let k = 0; k < 8; k++) add('stone', new T.ConeGeometry(0.15, 0.65, 4).translate(0, 1.4, 0).rotateZ((k * Math.PI) / 4), 0, 5.2)
  } else if (i === 1) { // Rain: a great water jar
    post(0.55, 2.2)
    const profile = [[0.35, 0], [0.95, 0.5], [1.1, 1.15], [0.75, 1.9], [0.45, 2.25], [0.8, 2.7], [0.55, 2.7]]
    add('stone', new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 12), 0, 2.2)
    add('glow', ring(1.1, 0.09).rotateX(Math.PI / 2), 0, 3.35)
    add('glow', ring(0.68, 0.08).rotateX(Math.PI / 2), 0, 4.9)
  } else if (i === 2) { // Root: living roots arching over the way, lit buds
    for (const [x, top, reach, r] of [[0, 5.6, 2, 0.3], [0.7, 4.3, 1.2, 0.22], [-0.6, 3.2, 0.3, 0.18]]) {
      const path = new T.CatmullRomCurve3([[x, 0, 0], [x + 0.45, top * 0.35, 0.35], [x - 0.3, top * 0.72, -0.25], [x - reach, top, 0]].map(([a, b, c]) => new T.Vector3(a, b, c)))
      add('stone', new T.TubeGeometry(path, 16, r, 5))
      add('glow', new T.IcosahedronGeometry(r * 1.25, 0), x - reach, top)
    }
  } else if (i === 3) { // Choir: three singing pipes
    for (const [x, h] of [[-0.8, 3.7], [0, 5.6], [0.8, 4.5]]) {
      add('stone', cyl(0.36, 0.26, h, 9), x, h / 2)
      add('glow', ring(0.36, 0.08).rotateX(Math.PI / 2), x, h)
      add('glow', new T.BoxGeometry(0.16, 0.6, 0.1), x, h - 0.9, -0.33)
    }
  } else if (i === 4) { // Salt: crystals off a broken block
    add('stone', new T.DodecahedronGeometry(1, 0).scale(1.3, 0.6, 1), 0, 0.4)
    // four tall ones and three stubs round the block
    const shards = [[0, 0, 4.4, 0.55, 0.04], [0.75, 0.2, 3, 0.38, -0.3], [-0.7, -0.2, 2.5, 0.36, 0.32], [0.3, -0.6, 1.9, 0.24, -0.12], [1.05, -0.35, 0.8, 0.2, -0.75], [-1.05, -0.45, 0.6, 0.18, 0.7], [-0.25, -0.8, 0.9, 0.16, 0.25]]
    shards.forEach(([x, z, h, r, lean], k) => add('salt', crystal(r, h, 41 + k).rotateZ(lean), x, 0.3, z))
    ;[[-0.95, -0.7, 0.5], [-0.45, -1, 0.3], [0.4, -0.95, 0.42], [1.2, -0.35, 0.55], [1.25, 0.4, 0.34], [-1.3, 0.1, 0.4]].forEach(([x, z, size], k) => add('salt', block(size, 0.5 + k * 1.3), x, 0.2 + size * 0.3, z))
    for (const [x, z] of [[-0.35, -0.85], [0.95, -0.5], [-1.1, 0.3]]) add('glow', new T.OctahedronGeometry(0.22).scale(0.8, 1.5, 0.8), x, 0.7, z)
  } else if (i === 5) { // Star: an armillary
    post(0.4, 3.6)
    add('stone', ring(1.15, 0.1), 0, 4.75)
    add('stone', ring(1.05, 0.09).rotateY(Math.PI / 2.6), 0, 4.75)
    add('stone', ring(0.95, 0.08).rotateX(Math.PI / 2.3), 0, 4.75)
    add('glow', new T.OctahedronGeometry(0.5).scale(0.75, 1.3, 0.75), 0, 4.75)
  } else if (i === 6) { // Ash: black spikes, embers at the root
    for (const [x, z, h, r, lean] of [[0, 0, 5.8, 0.6, 0.03], [0.85, 0.2, 3.9, 0.45, -0.3], [-0.8, 0.1, 3.3, 0.42, 0.33], [0.2, -0.6, 2.2, 0.3, -0.15]]) {
      add('dark', new T.ConeGeometry(r, h, 5).translate(0, h / 2, 0).rotateZ(lean), x, 0, z)
      // a molten tip, or black spikes vanish against the black ground
      add('glow', new T.ConeGeometry(r * 0.24, h * 0.22, 5).translate(0, h * 0.9, 0).rotateZ(lean), x, 0, z)
      add('glow', new T.OctahedronGeometry(r * 0.42), x + 0.25, 0.35, z - r)
    }
  } else { // Iron: a rack of pikes and a red seal
    for (const [x, h] of [[-0.9, 4.4], [-0.45, 5], [0, 5.7], [0.45, 5], [0.9, 4.4]]) {
      add('dark', cyl(0.09, 0.11, h, 6), x, h / 2)
      add('dark', new T.ConeGeometry(0.2, 0.6, 4), x, h + 0.3)
    }
    for (const y of [1.3, 3.9]) add('dark', new T.BoxGeometry(2.3, 0.22, 0.26), 0, y)
    add('dark', ring(0.62, 0.11), 0, 2.6, -0.16)
    add('glow', cyl(0.42, 0.42, 0.14, 14).rotateX(Math.PI / 2), 0, 2.6, -0.16)
  }
  return (Object.keys(parts) as (keyof typeof parts)[]).filter((m) => parts[m].length).map((m) => {
    const g = mergeGeometries(parts[m])!
    for (const p of parts[m]) p.dispose()
    return [m, g] as const
  })
}

type Ctx = {
  assets: Assets
  stone: T.Material
  y: (p: Point) => number
  busy: (p: Point, r: number) => boolean
  mark: (p: Point, r: number, h: number, k?: 'column', solid?: boolean) => Barrier
  scans?: ScanSpots
}

/** still: merged with the hill's props; live: what glows or turns */
export function templeApproach(still: T.Object3D, live: T.Object3D, a: Site, { assets, stone, y, busy, mark, scans }: Ctx) {
  const i = a.id, d = digSite(i), at = (x: number, z: number) => ({ x: d.x + x, z: d.z + z }), rng = rand(6007 + i * 17)
  // each stands at its own height: the camera clears the low ones and comes round in front of the tall ones
  // the drawn shape goes on as parts alone: r stays the circle that the scatter after this asks busy() about, so no island moves
  const post = (o: T.Object3D, p: Point, r: number, name: string) => {
    const b = mark(p, r, new T.Box3().setFromObject(o).max.y - y(p), 'column'), lean = -Math.sin(o.rotation.z) * o.scale.x // a leaning marker's slab is off its foot
    b.parts = shape(name, o.position.x + lean * Math.cos(o.rotation.y), o.position.y, o.position.z - lean * Math.sin(o.rotation.y), o.rotation.y, o.scale.x)
    b.h = height(b.parts)
  }
  const put = (source: T.Object3D, p: Point, yaw = 0, size = 1, dy = 0, lean = 0) => {
    const o = source.clone()
    // the lowest corner of its foot, so nothing hangs in the air on a slope
    o.position.set(p.x, Math.min(...[-0.6, 0.6].flatMap((e) => [y({ x: p.x + e, z: p.z }), y({ x: p.x, z: p.z + e })])) + dy, p.z)
    o.rotation.set(0, yaw, lean)
    o.scale.multiplyScalar(size)
    still.add(o)
    return o
  }
  // flagstones, from the lintel out to where the road begins, each vertex laid on the ground so none sinks into a slope.
  // The two sides are one wandering edge that fades into the ground: square slabs there drew a saw blade on the sand
  const edge = (z: number, side: number) => 1.9 + Math.min(0.3, Math.max(0, -z - 10) * 0.03) + 0.09 * Math.sin(z * 0.9 + side * 2) + 0.05 * Math.sin(z * 2.3 + side)
  const slabs: T.BufferGeometry[] = []
  for (let z = -1.5; z > -27; z -= 1.18)
    for (let x = -1.2; x <= 1.2; x += 1.2) {
      // the middle row breaks joint and each side slab reaches its own way in: butted alike they drew ruled lines down the whole path
      const side = Math.sign(x), p = at(x, side ? z : z + 0.59), inner = 0.56 - 0.3 * (Math.abs(p.z * 0.77 + side * 0.31) % 1)
      // the middle row is wider than its spacing and jittered; the sides butt exactly (an overlap would darken in the fade)
      const g = new T.BoxGeometry(1.28, 0.14, side ? 1.18 : 1.25, 3, 1, 3)
      if (!side) g.rotateY((rng() - 0.5) * 0.06).translate((rng() - 0.5) * 0.06, 0, (rng() - 0.5) * 0.08)
      g.translate(p.x, 0.005 + (side ? 0.006 : 0), p.z) // proud enough that the terrain between its vertices stays under
      const v = g.attributes.position, shade = 0.82 + rng() * 0.22, colors = new Float32Array(v.count * 4)
      const uv = g.attributes.uv
      for (let k = 0; k < v.count; k++) {
        const out = side ? (side * (v.getX(k) - p.x)) / 1.28 + 0.5 : 0, rz = v.getZ(k) - d.z // out: 0 by the middle row, 1 at the rim
        v.setX(k, (side ? d.x + side * (inner + out * (edge(rz, side) - inner)) : v.getX(k)) + pavingBend(i, rz))
        v.setY(k, v.getY(k) + y({ x: v.getX(k), z: v.getZ(k) }))
        uv.setXY(k, v.getX(k) / 2, v.getZ(k) / 2) // laid by world position: the stone runs on across the joints
        colors.set([shade, shade, shade, out > 0.99 || rz < -26.7 ? 0 : 1], k * 4)
      }
      g.setAttribute('color', new T.BufferAttribute(colors, 4))
      g.computeVertexNormals()
      const top = g.groups[2] // the top face alone: a 6 mm side face showed as a dark ruled line
      g.setIndex(Array.from(g.index!.array.slice(top.start, top.start + top.count)))
      g.clearGroups()
      slabs.push(g)
    }
  if (!worn) { const m = (worn = stone.clone()) as T.MeshStandardMaterial; m.color.setHex(0xf2e2bd); m.vertexColors = true; m.transparent = true }
  const paving = new T.Mesh(mergeGeometries(slabs)!, worn)
  for (const g of slabs) g.dispose()
  paving.receiveShadow = true
  paving.renderOrder = -1 // before the firelight pools and other ground glows, which lie over it
  still.add(paving)

  // marker pairs, one in three leaning
  let n = 0
  const court = courtOf(assets)
  for (const z of [-17, -22, -27])
    for (const side of [-1, 1]) {
      const p = at(side * 3.7 + pavingBend(i, z), z)
      if (busy(p, 0.6)) continue
      post(put(court.marker, p, (side * -Math.PI) / 2, 0.66, -0.15, n++ % 3 === 2 ? side * 0.16 : 0), p, 0.55, 'marker')
    }
  const look = lookOf(i, court.brazier), glyph = (spiral ??= glyphGeometry())
  const carve = (o: T.Object3D) => o.add(new T.Mesh(glyph, look.glow))
  for (const p of steleSpots(i)) {
    const stele = put(court.stele, p, Math.PI, 1, -0.05)
    carve(stele)
    post(stele, p, 0.6, 'stele')
  }
  // the shrine: a squat stele with a turquoise heart that turns
  const shrine = shrineSpot(i)
  const altar = put(court.stele, shrine, Math.PI, 0.55, -0.05)
  carve(altar)
  post(altar, shrine, 0.45, 'stele')
  // the temple's own silhouette, a pair either side of its mouth
  const shapes = crest(i), stoneOf = (court.stele.getObjectByName('CourtStone') as T.Mesh | undefined)?.material as T.Material | undefined
  for (const side of [-1, 1]) {
    const p = at(side * 7.8, -3.5) // wider than the steles, or they hide it from the road
    if (busy(p, 0.8)) continue
    const group = new T.Group()
    for (const [m, g] of shapes) {
      const mesh = new T.Mesh(g, m === 'glow' ? look.glow : m === 'dark' ? dark : m === 'salt' ? salt : stoneOf ?? stone)
      mesh.castShadow = m !== 'glow'
      mesh.receiveShadow = true
      group.add(mesh)
    }
    post(put(group, p, side < 0 ? Math.PI : 0, 1.05, -0.1), p, 1, `crest${i}`)
  }
  const gem = new T.Mesh(new T.OctahedronGeometry(0.28), new T.MeshStandardMaterial({ color: 0x8ff5e4, emissive: 0x25c9b4, emissiveIntensity: 1.6, roughness: 0.25 }))
  gem.position.set(shrine.x, y(shrine) + 2.25, shrine.z)
  live.add(gem)

  halo ??= glowTexture()
  const additive = { map: halo, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0, fog: false } as const
  const accent = DEPTH_THEMES[i].accent
  const flameGlow = new T.SpriteMaterial({ ...additive, color: accent }),
    pool = new T.MeshBasicMaterial({ ...additive, color: accent, polygonOffset: true, polygonOffsetFactor: -2 }),
    doorway = new T.MeshBasicMaterial({ ...additive, color: accent })
  const sprite = (p: Point, up: number, size: number, material: T.SpriteMaterial) => {
    const s = new T.Sprite(material)
    s.position.set(p.x, y(p) + up, p.z)
    s.scale.setScalar(size)
    live.add(s)
  }
  const brazier = court.brazier, firelight: T.BufferGeometry[] = [], fires: T.Mesh[] = []
  for (const side of [-1, 1]) {
    const p = at(side * 3.5, -6)
    if (busy(p, 0.6)) continue
    const bowl = put(brazier, p, side)
    bowl.traverse((o) => {
      if (o instanceof T.Mesh && o.name === 'CourtEmber' && look.ember) o.material = look.ember
    })
    const fire = look.fire.clone()
    fire.position.set(p.x, y(p) + 1.7, p.z)
    live.add(fire)
    fires.push(fire)
    post(bowl, p, 0.58, 'brazier')
    sprite(p, 2.1, 2.2, flameGlow) // a glow at the coals, not a lamp the size of the stele
    // firelight on the ground, without a light: a lit point light here would recompile every material
    // laid on the ground: a flat sheet is cut by every rise into a hard-edged slab
    const sheet = new T.PlaneGeometry(4.4, 4.4, 8, 8).rotateX(-Math.PI / 2).translate(p.x, 0, p.z), v = sheet.attributes.position
    for (let k = 0; k < v.count; k++) v.setY(k, y({ x: v.getX(k), z: v.getZ(k) }) + 0.12)
    firelight.push(sheet)
  }
  if (firelight.length) live.add(new T.Mesh(mergeGeometries(firelight)!, pool))
  for (const g of firelight) g.dispose()
  // the mouth breathes a little of the sea's light; it faces the road (double-sided additive is drawn twice)
  const glow = new T.Mesh(new T.PlaneGeometry(4.4, 5.6).rotateY(Math.PI), doorway)
  glow.position.set(d.x, y(d) + 2.1, d.z + 0.25)
  live.add(glow)

  if (scans)
    for (const side of [-1, 1]) {
      // one cliff either side, wide of the lintel: nearer, its open shell edges cut into the view from the door
      const size = 3.8, p = at(side * 14, 0.5)
      if (busy(p, size * 0.6)) continue
      // the lowest corner again: a cliff sized from its centre alone hangs over the downhill side
      const foot = Math.min(y(p), ...[-0.7, 0.7].flatMap((e) => [y({ x: p.x + e * size, z: p.z }), y({ x: p.x, z: p.z + e * size })]))
      const face = side < 0 ? 'rock_face_01' : 'rock_face_02', yaw = Math.PI - side * 0.35
      scans[face].push({ ...p, y: foot - size * 0.35, yaw, scale: size, light: 1.1, reach: 80 })
      const cliff = mark(p, size * 0.72, size, undefined, true)
      cliff.parts = [rock(stoneForm(face), p.x, foot - size * 0.35, p.z, yaw, size)]
      cliff.h = height(cliff.parts)
    }

  return {
    /** dusk: 0 by day, 1 at night */
    update(dusk: number, t: number) {
      flameGlow.opacity = dusk * (0.5 + 0.06 * Math.sin(t * 13.1))
      pool.opacity = dusk * (0.15 + 0.02 * Math.sin(t * 9.7))
      flameGlow.visible = pool.visible = dusk > 0.01 // invisible glows still cost their draw calls
      doorway.opacity = 0.13 + dusk * 0.02
      look.glow.emissiveIntensity = 0.35 + dusk * 0.5
      if (look.ember) look.ember.emissiveIntensity = 0.7 + dusk * 0.9
      for (let k = 0; k < fires.length; k++) {
        fires[k].visible = dusk > 0.15
        fires[k].scale.set(1, 1 + 0.07 * Math.sin(t * 3.3 + k * 2.4), 1)
      }
      gem.rotation.y = t * 0.8
    },
  }
}
