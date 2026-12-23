// 0.26 Draws the sea floor: corals, wrecks, ruins, light, bubbles, and what Simulation.deep holds (three.js side). One instanced
// mesh a shape, shared by every place in view, so the draws depend on which shapes are near, not on how many places
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { OldTooth } from './deep'
import { deepClock, deepTint, under } from './deep-look'
import { deepThings, HOLE, PLAIN, type DeepSite, type Thing, type ThingKind } from './deep-sites'
import type { Simulation } from './simulation'
import { FISH, Shoal, swims } from './shoal'
import { moving } from './look'
import { bare, clamp, rand, step, tau } from './world'
import { halo } from './prop-view'

/** Asset ids by place kind and n (canoas are wreck1 wherever they lie) and by thing kind. chest-* live in /props, the rest in /deep */
const ASSETS: Record<string, string> = {
  wreck0: 'wreck-nao', wreck1: 'wreck-canoa', ruin0: 'ballcourt', ruin1: 'sunken-plaza', grotto: 'grotto-arch',
  whalefall: 'whale-fall', hole: 'bluehole-rim', clam: 'giant-clam', oyster: 'pearl-oyster', vent: 'bubble-vent', conch: 'conch-stone',
  ray: 'stingray', chest: 'chest-drift', carved: 'chest-carved', sungold: 'chest-sungold', strongbox: 'strongbox',
}
/** The asset ids whose files exist (each with its -lod): a name here is loaded and replaces the built shape, so nothing asks for a 404.
 *  A file has its origin on the sea bed and its long side on z; anything with a lid names its nodes 'base' and 'lid' */
const LISTED: readonly string[] = [
  'stingray',
  'wreck-nao', 'wreck-canoa', 'giant-clam', 'pearl-oyster', 'bubble-vent', 'conch-stone', 'chest-drift', 'chest-carved', 'chest-sungold', 'strongbox',
  'ballcourt', 'sunken-plaza', 'grotto-arch', 'whale-fall', 'bluehole-rim',
]
/** What grows, once the kits are in: several shapes to a kind. [file, its nodes, scale against the built shape, sways] */
const KITS: Record<string, [string, string[], number, boolean]> = {
  head: ['coral-kit', ['brain', 'table', 'pillar', 'sponge'], 1.15, false],
  branch: ['coral-kit', ['staghorn', 'elkhorn'], 1, false],
  fan: ['coral-kit', ['fan', 'tubes'], .85, false],
  tuft: ['seagrass-kit', ['grass_a', 'grass_b', 'grass_c'], 1.7, true],
  whip: ['seagrass-kit', ['whip_a', 'whip_b'], .85, true],
  bits: ['seagrass-kit', ['starfish', 'urchin', 'shells'], 1, false],
}

/** Yellows glow lime under blue light: these take a duller, redder one. Linear, over the kit's own colours */
const TINTS: Record<string, [number, number, number] | undefined> = { brain: [.62, .36, 1.1], pillar: [.72, .4, 1.3] }

const REACH = 90, GLINT = 45
const M = new T.Matrix4(), N = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(0, 0, 0, 'YXZ'), P = new T.Vector3(), S = new T.Vector3(), C = new T.Color()
const WHITE = new T.Color(0xffffff)
const UP = new T.Vector3(0, 1, 0), A = new T.Vector3(), B = new T.Vector3(), ONE = new T.Vector3(1, 1, 1)

// ---- Shapes: merged primitives with vertex colours ----
type G = T.BufferGeometry
function paint(g: G, color: number) {
  const colors = new Float32Array(g.attributes.position.count * 3)
  C.set(color)
  for (let i = 0; i < colors.length; i += 3) C.toArray(colors, i)
  return g.setAttribute('color', new T.BufferAttribute(colors, 3))
}
function part(g: G, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (g.index) {
    const flat = g.toNonIndexed()
    g.dispose()
    g = flat
  }
  g.deleteAttribute('uv')
  return paint(g.applyMatrix4(M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), ONE)), color)
}
const merge = (parts: G[]) => {
  const g = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return g
}
const box = (w: number, h: number, d: number) => new T.BoxGeometry(w, h, d)
/** A boulder; a pebble keeps its facets */
export const rock = (r: number) => {
  if (r < .3) return new T.DodecahedronGeometry(r)
  const g = mergeVertices(new T.IcosahedronGeometry(1, 2).deleteAttribute('uv').deleteAttribute('normal')), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    A.fromBufferAttribute(p, i)
    A.multiplyScalar(r * (1 + .1 * Math.sin(A.x * 5 + r * 40) * Math.sin(A.z * 4 - A.y * 3) + .06 * Math.sin(A.y * 9 + A.x * 7)))
    p.setXYZ(i, A.x, A.y, A.z)
  }
  g.computeVertexNormals()
  return g
}
const ball = (r: number, n = 8) => new T.SphereGeometry(r, n, 5)
const ring = (r: number, thick: number, arc = tau, n = 12) => new T.TorusGeometry(r, thick, 4, n, arc)
const lathe = (points: [number, number][], n = 10) => new T.LatheGeometry(points.map(([x, y]) => new T.Vector2(x, y)), n)
/** A tapering rod from one point to another */
function rod(color: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1 = r0, n = 5) {
  B.set(bx - ax, by - ay, bz - az)
  const len = B.length(), g = new T.CylinderGeometry(r1, r0, len, n, 1, true)
  g.applyQuaternion(Q.setFromUnitVectors(UP, B.divideScalar(len)))
  return part(g, color, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
}

const WOOD = 0x3a2a20, TIMBER = 0x50382a, LIME = 0xc4bb9e, SHADE = 0x938b74, BONE = 0xe6dcc0, BRASS = 0xd9a441, EMBER = 0xe0702f

function nao(low: boolean) {
  const out = [part(box(.5, .5, 20), WOOD, 0, .25, 0)], half = (z: number) => 3.2 * Math.sin(Math.PI * (z + 12) / 24)
  const at = (side: number, a: number, z: number) => A.set(side * half(z) * Math.sin(a), half(z) * (.85 - Math.cos(a)), z)
  for (let i = 0; i <= 10; i++) {
    const z = i * 2 - 10, r = half(z)
    if (i !== 5) out.push(part(ring(r, .16, Math.PI, low ? 6 : 10), TIMBER, 0, r * .85, z, 0, 0, Math.PI))
  }
  // two halves: the planking is gone amidships and higher up
  for (const side of [-1, 1])
    for (const [k, a] of [.4, .85, 1.3].entries())
      for (let i = 0; i < 10; i++) {
        if (i === 4 || i === 5 || (k === 2 && (i * 7 + side + 9) % 3 === 0)) continue
        const p = at(side, a, i * 2 - 10), x = p.x, y = p.y
        const q = at(side, a, i * 2 - 8)
        out.push(rod(k === 1 ? WOOD : TIMBER, x, y, i * 2 - 10, q.x, q.y, q.z, .2, .2, 4))
      }
  out.push(
    rod(WOOD, 0, .2, -10, 0, 3.6, -12, .3, .2), part(box(4, .25, 3.6), TIMBER, 0, 2.45, 8), part(box(3.6, 1.1, .2), WOOD, 0, 3, 9.8),
    rod(WOOD, 0, .3, -2, .9, 9, -2.5, .34, .18, 7), rod(WOOD, -2.6, 6.2, -2.3, 3.8, 6.8, -2.4, .12),
    rod(TIMBER, -2, .3, 1.5, -6.5, .4, -3.5, .26, .18, 7), rod(0x4f8f7d, 3.4, .35, -6, 4.6, .55, -4.6, .26, .17, 8),
    part(box(.45, .55, .45), BRASS, 1.5, 3.75, 9.8), part(ring(.22, .05), BRASS, 1.5, 4.15, 9.8),
  )
  for (let i = 0; i < 6; i++) {
    const len = .7 + ((i * 5) % 4) * .5
    out.push(part(box(.42, len, .04), 0x9d957c, -1.7 + i * .85, 6.3 + i * .08 - len / 2, -2.35, 0, 0, (i % 3 - 1) * .08))
  }
  return merge(out)
}
function canoa(low: boolean) {
  const hull = new T.CylinderGeometry(.9, .9, 11.4, low ? 6 : 10, low ? 6 : 12, true, -Math.PI / 2, Math.PI)
  hull.rotateX(Math.PI / 2)
  const p = hull.attributes.position
  for (let i = 0; i < p.count; i++) {
    const f = .22 + .78 * Math.sqrt(Math.max(0, 1 - (p.getZ(i) / 5.8) ** 2))
    p.setXY(i, p.getX(i) * f, p.getY(i) * f)
  }
  hull.computeVertexNormals()
  const out = [part(hull, TIMBER, 0, .8, 0), rod(WOOD, 0, .7, -5.6, 0, 1.9, -6.5, .24, .14, 6), part(ball(.26), BRASS, 0, 2, -6.55)]
  for (const side of [-1, 1])
    out.push(rod(0xa8482a, side * .2, .8, -5.7, side * .9, .82, 0, .09), rod(0xa8482a, side * .9, .82, 0, side * .2, .8, 5.7, .09))
  for (const z of [-2.6, 0, 2.6]) out.push(part(box(1.6, .08, .28), WOOD, 0, .62, z))
  for (const [x, y, z, roll] of [[.1, .3, 1.2, 0], [-1.7, .05, -.8, 1.3], [-1.4, .05, 1.9, -1.9]])
    out.push(part(lathe([[0, 0], [.2, 0], [.36, .22], [.33, .45], [.17, .6], [.22, .7]], 8), 0xb5643c, x, y, z, roll))
  return merge(out)
}
function court() {
  const out: G[] = []
  for (const side of [-1, 1])
    for (let k = -1; k <= 1; k++) {
      const z = k * 3.6, x = side * 5, face = x - side * .28, motif = (k + 1 + (side > 0 ? 1 : 0)) % 3
      out.push(part(box(.5, 2.4, 2.9), LIME, x, 1.2, z), part(box(.7, .18, 3.1), SHADE, x, 2.46, z))
      // our own carving: waves, a spiral, a lattice
      if (motif === 0)
        for (let row = 0; row < 3; row++)
          for (let i = 0; i < 4; i++) out.push(part(ring(.3, .05, Math.PI, 5), SHADE, face, .6 + row * .6, z - .9 + i * .6, i % 2 ? Math.PI : 0, Math.PI / 2))
      else if (motif === 1)
        for (let i = 0; i < 6; i++) out.push(part(ring(.9 - i * .14, .06, Math.PI, 9), SHADE, face, 1.2, z + (i % 2 ? .07 : -.07), i % 2 ? Math.PI : 0, Math.PI / 2))
      else
        for (let i = -2; i <= 2; i++)
          for (const lean of [-.7, .7]) out.push(part(box(.06, .08, 1.7), SHADE, face, 1.2 + i * .28, z + i * .22 * Math.sign(lean), lean))
    }
  for (const side of [-1, 1]) out.push(part(ring(.75, .2), LIME, side * 4.45, 2.9, 0, 0, Math.PI / 2), part(ring(.75, .06), 0xb5643c, side * 4.25, 2.9, 0, 0, Math.PI / 2))
  for (let i = -3; i <= 3; i++) out.push(part(box(2.6, .14, 1.5), SHADE, (i % 2) * .5, .06, i * 1.7, 0, i * .05))
  return merge(out)
}
function plaza() {
  // the terrace stands behind the middle: the chest there stays in the open
  const out = [part(box(8, .5, 5), SHADE, 1, .25, 7), part(box(6.2, .5, 3.8), LIME, 1, .75, 7.4), part(box(4.4, .5, 2.6), LIME, 1, 1.25, 7.8)]
  for (const [x, z, h] of [[-4.5, -3, 3.4], [4.5, -3.5, 1.5], [4.8, 3, 2.8], [-4.2, 3, .8], [-1.8, 7.8, 3.6], [3.8, 7.8, 2.2]]) {
    const base = z > 7 ? 1.4 : 0
    out.push(part(box(.95, .25, .95), SHADE, x, base + .12, z), part(new T.CylinderGeometry(.32, .38, h, 8), LIME, x, base + h / 2 + .2, z))
    if (h > 3) out.push(part(box(.9, .28, .9), SHADE, x, base + h + .3, z))
  }
  for (const [x, z, yaw] of [[2.2, -6, 1.2], [-2.6, -3.6, .4]])
    for (let i = 0; i < 3; i++) out.push(part(new T.CylinderGeometry(.34, .34, .9, 8), LIME, x + Math.sin(yaw) * i * 1.05, .34, z + Math.cos(yaw) * i * 1.05, Math.PI / 2, yaw))
  for (const [x, y, z, r] of [[4.9, 3.1, 3, .34], [5.1, 2.8, 3.2, .22], [4.6, 3.2, 2.8, .18]]) out.push(part(rock(r), EMBER, x, y, z))
  return merge(out)
}
function arch() {
  const out: G[] = []
  for (const deg of [30, 180, 270]) {
    const fx = Math.cos(deg * tau / 360) * 4.5, fz = Math.sin(deg * tau / 360) * 4.5
    let x = fx, y = -.2, z = fz
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, u = 1 - t, nx = fx * (u * u + 1.7 * u * t), nz = fz * (u * u + 1.7 * u * t), ny = 4.3 * (1 - u * u)
      out.push(rod(i % 2 ? LIME : SHADE, x, y, z, nx, ny, nz, .85 - i * .06, .79 - i * .06, 7), part(rock(.8 - i * .05), i % 2 ? SHADE : LIME, nx, ny, nz, i, deg))
      ;(x = nx), (y = ny), (z = nz)
    }
  }
  out.push(part(rock(1), LIME, 0, 4.45, 0))
  for (const [x, y, z, r] of [[.4, 5.3, .2, .34], [.8, 5.05, -.2, .24], [-.3, 5.35, -.3, .2], [3.6, 2.7, 1.7, .24]]) out.push(part(rock(r), EMBER, x, y, z))
  return merge(out)
}
function whale(low: boolean) {
  const out: G[] = []
  for (let i = 0; i < 22; i++) {
    const z = i * .56 - 5.6, y = .45 + .3 * Math.sin(i * .2), r = .26 * (1 - i / 34)
    out.push(part(new T.CylinderGeometry(r, r, .4, low ? 5 : 8), BONE, 0, y, z, Math.PI / 2), part(box(.07, r * 2.4, .2), BONE, 0, y + r * 1.6, z, .35))
    if (i > 2 && i < 14)
      for (const side of [-1, 1]) {
        const w = 1.9 * Math.sin(Math.PI * (i - 1) / 15)
        out.push(rod(BONE, 0, y, z, side * w * .7, y + w * .45, z + .1, .09, .08), rod(BONE, side * w * .7, y + w * .45, z + .1, side * w, y + .1, z + .25, .08, .07))
        if (i % 3 !== 2) out.push(rod(BONE, side * w, y + .1, z + .25, side * w * .75, 0, z + .4, .07, .03))
      }
  }
  out.push(
    part(rock(.85), BONE, 0, .7, -6.4), rod(BONE, 0, .9, -6.6, 0, .35, -9.4, .55, .12, 6),
    rod(BONE, -.8, .25, -6, -.45, .15, -9.2, .2, .08), rod(BONE, .8, .25, -6, .45, .15, -9.2, .2, .08),
  )
  for (const [x, z, r] of [[1.4, -3, .5], [-1.6, 1, .7], [.8, 3.6, .45], [-.9, -5.8, .4]]) {
    const mat = rock(r)
    mat.scale(1, .12, 1.3)
    out.push(part(mat, 0xc97f2a, x, .06, z))
  }
  return merge(out)
}
function shaft(low: boolean) {
  const n = low ? 14 : 24, wall = part(new T.CylinderGeometry(HOLE.r, HOLE.r * .82, 12, n, 4, true), 0xffffff, 0, -6.05, 0)
  const p = wall.attributes.position, c = wall.attributes.color
  for (let i = 0; i < p.count; i++) {
    C.set(0x56625c).lerp(new T.Color(0x020507), clamp(-p.getY(i) / 9))
    c.setXYZ(i, C.r, C.g, C.b)
  }
  const out = [wall, part(new T.CircleGeometry(HOLE.r * .83, n), 0x010304, 0, -12, 0, -Math.PI / 2), part(ring(HOLE.r + .15, .35, tau, n * 2), SHADE, 0, -.1, 0, Math.PI / 2)]
  for (let i = 0; i < 7; i++) out.push(part(rock(.7), 0x39443f, Math.sin(i * 2.4) * (HOLE.r - .5), -1 - i * .9, Math.cos(i * 2.4) * (HOLE.r - .5), i, i * 2))
  out.push(part(rock(.35), EMBER, HOLE.r + .4, .35, 0))
  return merge(out)
}
function den() {
  const out = [part(new T.CircleGeometry(.85, 10), 0x05090c, 0, .55, .45, -.25)]
  for (let i = 0; i < 8; i++) {
    const a = i / 7 * Math.PI
    out.push(part(rock(.55 + (i % 3) * .12), i % 2 ? SHADE : 0x6f6a58, Math.cos(a) * 1.15, Math.sin(a) * 1.05 + .1, 0, i, i * 2))
  }
  out.push(part(rock(1.1), 0x6f6a58, 0, .5, -.8), part(lathe([[0, 0], [.2, .04], [.14, .16], [0, .2]], 7), 0xc8503a, .9, .05, .9))
  return merge(out)
}
function stone() {
  const g = rock(1)
  g.scale(1, .62, .86)
  return part(g, 0xffffff, 0, .2, 0)
}
function head(low: boolean) {
  const g = new T.IcosahedronGeometry(1, low ? 1 : 2), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    A.fromBufferAttribute(p, i).multiplyScalar(1 + .13 * Math.sin(A.x * 9 + A.y * 4) * Math.sin(A.z * 8 - A.y * 6))
    p.setXYZ(i, A.x, A.y * .68, A.z)
  }
  g.computeVertexNormals()
  return part(g, 0xffffff, 0, .45, 0)
}
function fan(low: boolean) {
  const out = [rod(0xb8b8b8, 0, -.1, 0, 0, .35, 0, .09, .06)], n = low ? 5 : 9
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1) - .5) * 2.4, len = 1.05 + .2 * Math.sin(i * 4)
    out.push(rod(0xffffff, 0, .3, 0, Math.sin(a) * len, .3 + Math.cos(a) * len, 0, .045, .018, 3))
  }
  for (const r of [.55, .9]) out.push(part(ring(r, .02, 2.4, low ? 5 : 10), 0xdddddd, 0, .3, 0, 0, 0, Math.PI / 2 - 1.2))
  return merge(out)
}
function branch() {
  const out: G[] = []
  for (let i = 0; i < 6; i++) {
    const a = i * 2.39, r = .25 + (i % 3) * .14, x = Math.sin(a) * r, z = Math.cos(a) * r, y = .5 + ((i * 3) % 5) * .15
    out.push(rod(0xd8d8d8, 0, -.05, 0, x, y * .6, z, .11, .075), rod(0xffffff, x, y * .6, z, x * 1.5, y, z * 1.5, .075, .03))
    out.push(rod(0xffffff, x, y * .6, z, x * .7 + .15, y * .98, z * 1.4, .05, .025, 3))
  }
  return merge(out)
}
/** Turtle grass: tapering blades, swayed by the material */
function tuft() {
  const position: number[] = [], color: number[] = [], index: number[] = []
  for (let b = 0; b < 5; b++) {
    const a = b * 2.39, len = .55 + ((b * 3) % 5) * .11, x = Math.sin(a) * .16, z = Math.cos(a) * .16
    for (let s = 0; s <= 4; s++) {
      const t = s / 4, w = .045 * (1 - t * .8), out = 1 + t * t * 1.6, v = position.length / 3
      position.push(x * out - Math.cos(a) * w, len * t, z * out + Math.sin(a) * w, x * out + Math.cos(a) * w, len * t, z * out - Math.sin(a) * w)
      C.set(0x35603f).lerp(new T.Color(0x96b362), t)
      color.push(C.r, C.g, C.b, C.r, C.g, C.b)
      if (s < 4) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
function whip() {
  const out: G[] = []
  for (const [x, z, h] of [[0, 0, 4.6], [.3, .2, 3.4], [-.25, .1, 2.6]])
    for (let s = 0; s < 6; s++)
      out.push(rod(s % 2 ? 0x8c3f57 : 0xa04c5e, x + Math.sin(s * .9) * .07, h * s / 6, z, x + Math.sin((s + 1) * .9) * .07, h * (s + 1) / 6, z, .05 - s * .005, .045 - s * .005, 4))
  out.push(part(ball(.07, 5), BRASS, Math.sin(5.4) * .07, 4.6, 0))
  return merge(out)
}

// chests and strongbox share one shape; the instance colour is the wood
const CW = .9, CH = .5, CD = .6
function coffer(): [G, G] {
  const dome = (r: number, w: number, color: number, x: number) => {
    const g = new T.CylinderGeometry(r, r, w, 8, 1, false, 0, Math.PI)
    g.rotateZ(Math.PI / 2)
    g.scale(1, .72, 1)
    return part(g, color, x, .02, CD / 2)
  }
  const base = [part(box(CW, CH, CD), 0xffffff, 0, CH / 2), part(box(.14, .14, .05), 0xfff0a0, 0, CH - .1, CD / 2 + .02)]
  const lid = [dome(CD / 2, CW, 0xffffff, 0), part(box(.16, .15, .06), 0xfff0a0, 0, .04, CD + .01)]
  for (const x of [-CW * .34, CW * .34]) {
    base.push(part(box(.1, CH + .02, CD + .04), 0x6c6c6c, x, CH / 2))
    lid.push(dome(CD / 2 + .02, .1, 0x6c6c6c, x))
  }
  base.push(part(box(CW + .04, .07, CD + .04), 0x6c6c6c, 0, .035))
  return [merge(base), merge(lid)]
}
/** Giant clam and, small, the pearl oyster. The lid is built from its hinge forward */
function shell(low: boolean): [G, G] {
  const valve = (top: boolean) => {
    const g = new T.SphereGeometry(.7, low ? 12 : 20, low ? 3 : 5, 0, tau, top ? 0 : Math.PI / 2, Math.PI / 2), p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      A.fromBufferAttribute(p, i)
      const f = 1 + .13 * Math.cos(Math.atan2(A.x, A.z) * (low ? 6 : 9)) * Math.hypot(A.x, A.z) / .7
      p.setXYZ(i, A.x * f, A.y * (top ? .5 : .6), A.z * f)
    }
    g.computeVertexNormals()
    return g
  }
  const base = [
    part(valve(false), 0xe8e0d0, 0, .42, 0), part(ring(.52, .09, tau, low ? 10 : 16), 0x2a7bd8, 0, .4, 0, Math.PI / 2),
    part(new T.CircleGeometry(.6, 10), 0x5a3d68, 0, .37, 0, -Math.PI / 2), part(ball(.13), 0xfff1d0, 0, .47, 0),
  ]
  return [merge(base), merge([part(valve(true), 0xe8e0d0, 0, 0, .7)])]
}
function vent() {
  return merge([
    part(lathe([[.42, 0], [.3, .2], [.2, .45], [.24, .72], [.16, .76], [.12, .5]], 9), 0x9b8f7a),
    part(ring(.2, .05, tau, 9), 0xf0c92e, 0, .75, 0, Math.PI / 2), part(rock(.2), SHADE, .36, .08, .1), part(rock(.14), SHADE, -.3, .06, -.2),
  ])
}
function conch() {
  const out = [part(box(.9, 1.6, .35), LIME, 0, .8, 0), part(box(1.2, .2, .6), SHADE, 0, .1, 0), part(box(1, .14, .42), SHADE, 0, 1.66, 0)]
  for (let i = 0; i < 4; i++) out.push(part(ring(.34 - i * .08, .035, Math.PI, 8), BRASS, i % 2 ? .04 : -.04, .95, .19, 0, 0, i % 2 ? Math.PI : 0))
  return merge(out)
}
function ray() {
  const disc = new T.CircleGeometry(.6, 4)
  disc.scale(1, .85, 1)
  return merge([part(disc, 0x9c8a66, 0, .07, 0, -Math.PI / 2), part(rock(.14), 0x8a7a58, 0, .06, -.05), rod(0x6e6048, 0, .06, .4, .1, .05, 1.3, .045, .012, 3)])
}

/** The Spanish bell. Its mouth is at y 0 */
function bell(low: boolean) {
  const n = low ? 9 : 14
  return merge([
    part(lathe([[.52, 0], [.42, .12], [.32, .4], [.3, .72], [.2, .9], [0, .95]], n), 0x5f8a6c),
    part(ring(.5, .055, tau, n), BRASS, 0, .03, 0, Math.PI / 2), part(ring(.31, .025, tau, n), 0x3f6450, 0, .55, 0, Math.PI / 2),
    part(ring(.13, .045, tau, 8), 0x3f6450, 0, 1.03, 0), part(ball(.11, 6), 0x2c3a30, 0, .08, 0),
  ])
}
/** Links from y 0 to y 1, stretched to whatever the chain spans */
function chain() {
  const out: G[] = []
  for (let i = 0; i < 6; i++) out.push(part(ring(.1, .03, tau, 7), 0x6a7268, 0, (i + .5) / 6, 0, 0, i % 2 ? Math.PI / 2 : 0))
  return merge(out)
}
/** How a wreck lies on its slope: a flat one would hang its low end in the water */
function lie(a: DeepSite) {
  const yaw = -a.yaw, sin = Math.sin(yaw) * 4, cos = Math.cos(yaw) * 4, h = (x: number, z: number) => Math.max(PLAIN, bare({ x: a.x + x, z: a.z + z }))
  const lean = (d: number) => clamp(Math.atan(d / 8), -.4, .4)
  return { tip: -lean(h(sin, cos) - h(-sin, -cos)), roll: lean(h(cos, -sin) - h(-cos, sin)) }
}
/** A soft dark puff: solid in the middle, nothing at the rim (vertex alpha) */
function puff() {
  const g = new T.RingGeometry(0, 1, 14, 3), p = g.attributes.position, colors = new Float32Array(p.count * 4)
  for (let i = 0; i < p.count; i++) colors.set([1, 1, 1, .5 * (1 - Math.hypot(p.getX(i), p.getY(i)) ** 1.5)], i * 4)
  return g.setAttribute('color', new T.BufferAttribute(colors, 4))
}
/** A shaft of light from the surface down, 1 m wide and 7 m long */
function beam() {
  const g = new T.PlaneGeometry(1, 7, 2, 2), p = g.attributes.position, colors = new Float32Array(p.count * 3)
  g.translate(0, -3.5, 0)
  for (let i = 0; i < p.count; i++) colors.fill((p.getX(i) ? 0 : 1) * (p.getY(i) < -5 ? 0 : p.getY(i) < -1 ? 1 : .35), i * 3, i * 3 + 3)
  return g.setAttribute('color', new T.BufferAttribute(colors, 3))
}

type Slot = { mesh: T.InstancedMesh; more?: T.InstancedMesh[]; lid?: T.InstancedMesh; hinge: T.Vector3; swing: number; dynamic: boolean; built: boolean }
type Item = { key: string; x: number; y: number; z: number; yaw: number; s: number; sy: number; color: number; tip?: number; roll?: number }
const COURT = '4:ruin:0' // its sun-gold hoard is the bell
const WARM_WOOD: Partial<Record<ThingKind, number>> = { chest: 0xb6a58a, carved: 0x77492a, sungold: 0xe0a21f, strongbox: 0x4a3c33 }
const COLORS: Record<string, number[]> = {
  stone: [0xb9ae93, 0x9a927c, 0x847f70], head: [0xe29179, 0xbf665d, 0xd9a441, 0x958bd8, 0x8fa58a], fan: [0xd9687a, 0xb05c9c, 0xe08a4a],
  branch: [0xf1ac6a, 0xdb805a, 0xbfaa87], tuft: [0xffffff, 0xd4e6a8], whip: [0xffffff], bits: [0xffffff],
}
// how many of each a place grows: stone, head, fan, branch, tuft, whip, bits (starfish, urchins and shells: only the kit has them)
const GROWS: Record<DeepSite['kind'], number[]> = {
  reef: [14, 13, 11, 12, 34, 0, 12], maze: [4, 3, 0, 0, 0, 14, 6], clam: [10, 6, 4, 4, 22, 0, 10], grotto: [8, 6, 6, 4, 14, 0, 6],
  wreck: [10, 5, 5, 4, 18, 0, 6], ruin: [10, 5, 4, 4, 12, 0, 6], hole: [22, 7, 5, 0, 6, 4, 4], whalefall: [8, 2, 0, 0, 12, 0, 8],
}
const KIT = ['stone', 'head', 'fan', 'branch', 'tuft', 'whip', 'bits']
// cells a light shaft may stand in, nearest first: 7 compact, 14 balanced
const CELLS = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [0, 2], [-2, 0], [0, -2], [2, 1]]
const noise = (u: number, v: number, k: number) => ((Math.imul(Math.imul(u, 73856093) ^ Math.imul(v, 19349663) ^ k, 1274126177) >>> 8) % 1000) / 1000
const seed = (id: string) => {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return h >>> 0
}
const slotOf = (a: DeepSite) => (a.kind === 'wreck' ? (a.n === 1 || a.site >= 8 ? 'wreck1' : 'wreck0') : a.kind === 'ruin' ? `ruin${a.n}` : a.kind)

export class DeepView {
  private readonly group = new T.Group()
  private readonly solid = new T.Group()
  private readonly slots: Record<string, Slot> = {}
  private readonly geometries = new Set<G>()
  private readonly materials = new Set<T.Material>()
  private readonly meshes: T.InstancedMesh[] = []
  private readonly sparks: T.InstancedMesh
  private readonly shafts: T.InstancedMesh
  private readonly snow: T.Points
  private readonly sand: T.Mesh
  private readonly hole = { value: new T.Vector3() }
  private readonly sway = { value: 1 }
  private readonly drift = { value: 0 }
  private readonly swayed: (m: T.Material) => T.Material
  private readonly files = new Map<string, Promise<T.Object3D>>()
  private ready: ((o: T.Object3D) => Promise<unknown>) | undefined
  private shoal: Shoal | undefined
  private readonly layouts = new Map<string, Item[]>()
  private readonly asked = new Set<string>()
  private shown: DeepSite[] = []
  private near: DeepSite[] = []
  private dirty = true
  private gone = false
  private still = false

  /** Hands the reef round the hero (reef.ts) the kit's shapes: 0 branches, 1 mounds, 2 grass */
  dress: ((kind: number, shapes: T.InstancedMesh[]) => void) | undefined

  constructor(protected readonly scene: T.Object3D, protected readonly low: boolean, stony?: T.Material, sand?: T.Texture) {
    const flat = { vertexColors: true, roughness: .85, flatShading: true, side: T.DoubleSide }
    const solid = this.own(new T.MeshStandardMaterial(flat))
    const swaying = this.own(new T.MeshStandardMaterial(flat))
    this.swayed = (m) => {
      m.onBeforeCompile = (s) => {
      s.uniforms.deepTime = deepClock
      s.uniforms.swayAmp = this.sway
      s.vertexShader = 'uniform float deepTime;\nuniform float swayAmp;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef USE_INSTANCING
  float swayPhase = instanceMatrix[3].x * 0.61 + instanceMatrix[3].z * 0.37;
  float swayH = max(0.0, position.y);
  swayH *= min(swayH, 1.4) * swayAmp;
  transformed.x += sin(deepTime * 1.3 + swayPhase + position.y) * swayH * 0.12;
  transformed.z += cos(deepTime * 0.9 + swayPhase) * swayH * 0.07;
  #endif`)
      }
      m.customProgramCacheKey = () => 'sway'
      return m
    }
    this.swayed(swaying)
    deepTint(solid)
    deepTint(swaying)
    if (stony) deepTint(this.own(stony))
    const domed = this.own(new T.MeshBasicMaterial({ color: 0x9fe8ee, transparent: true, opacity: .2, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }))

    const one = (key: string, g: G, n: number, m: T.Material = solid, dynamic = false) =>
      (this.slots[key] = { mesh: this.instances(g, m, n), hinge: new T.Vector3(), swing: -1, dynamic, built: true })
    one('wreck0', nao(low), 6)
    one('wreck1', canoa(low), 8)
    one('ruin0', court(), 4)
    one('ruin1', plaza(), 4)
    one('grotto', arch(), 6, stony)
    one('whalefall', whale(low), 3)
    one('hole', shaft(low), 2, stony)
    one('den', den(), 8, stony)
    one('stone', stone(), 320, stony)
    one('head', head(low), 200)
    // compact grows fans for branches and tufts for whips: two draws fewer
    one('fan', fan(low), 200, swaying)
    one('tuft', tuft(), 800, swaying)
    if (low) (this.slots.branch = this.slots.fan), (this.slots.whip = this.slots.tuft)
    else {
      one('branch', branch(), 160)
      one('whip', whip(), 64, swaying)
    }
    const lidded = (key: string, [base, lid]: [G, G], n: number, hinge: T.Vector3) =>
      (this.slots[key] = { mesh: this.instances(base, solid, n), lid: this.instances(lid, solid, n), hinge, swing: -1, dynamic: true, built: true })
    this.slots.chest = this.slots.carved = this.slots.sungold = this.slots.strongbox = lidded('chest', coffer(), 48, new T.Vector3(0, CH, -CD / 2))
    this.slots.clam = this.slots.oyster = lidded('clam', shell(low), 160, new T.Vector3(0, .42, -.7))
    one('vent', vent(), 48, solid, true)
    one('conch', conch(), 12, solid, true)
    one('ray', ray(), 24, solid, true)
    one('bell', bell(low), 2, solid, true)
    one('chain', chain(), 2, solid, true)
    one('ink', puff(), 48, this.own(new T.MeshBasicMaterial({ color: 0x0a0712, vertexColors: true, transparent: true, depthWrite: false })), true)
    one('airbell', new T.SphereGeometry(1.8, low ? 10 : 16, low ? 4 : 6, 0, tau, 0, Math.PI / 2), 6, domed, true)

    const light = this.own(new T.MeshBasicMaterial({ vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false }))
    this.sparks = this.instances(halo(10), light, 512, this.group)
    this.shafts = this.instances(beam(), this.own(new T.MeshBasicMaterial({ vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: T.DoubleSide })), low ? 7 : 14)

    // the flat floor past the shelf, where the island tiles cut theirs away
    const floor = this.own(new T.MeshStandardMaterial({ color: 0xc3b48c, roughness: 1 }))
    floor.onBeforeCompile = (s) => {
      s.uniforms.deepHole = this.hole
      s.uniforms.deepSand = { value: sand ?? null }
      s.fragmentShader = 'uniform vec3 deepHole;\nuniform sampler2D deepSand;\n' + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  if (deepHole.z > 0.0 && distance(vDeep.xz, deepHole.xy) < deepHole.z) discard;
  ${sand ? `// the island's own sand, wet, so the shelf runs on into the plain without a seam; the ripples are the current's
  vec3 grit = mix(texture2D(deepSand, vDeep.xz * 0.19).rgb, texture2D(deepSand, vDeep.xz * 0.043 + vec2(0.61, 0.23)).rgb, 0.38);
  float fine = texture2D(deepSand, vDeep.xz * 0.97).g;
  diffuseColor.rgb = grit * vec3(0.47, 0.41, 0.31) * (0.62 + 0.9 * fine);` : ''}
  diffuseColor.rgb *= 0.86 + 0.14 * sin(vDeep.x * 0.9 + 2.0 * sin(vDeep.z * 0.43)) * sin(vDeep.z * 0.71 + sin(vDeep.x * 0.31));`)
    }
    floor.customProgramCacheKey = () => (sand ? 'sand-photo' : 'sand')
    deepTint(floor)
    const disc = new T.CircleGeometry(220, low ? 24 : 48)
    disc.rotateX(-Math.PI / 2)
    this.geometries.add(disc)
    this.sand = new T.Mesh(disc, floor)

    const motes = low ? 220 : 600, at = new Float32Array(motes * 3), random = rand(7)
    for (let i = 0; i < at.length; i++) at[i] = random() * 24
    const cloud = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(at, 3))
    this.geometries.add(cloud)
    const snow = this.own(new T.PointsMaterial({ color: 0xbfe8ea, size: .045, transparent: true, opacity: .5, depthWrite: false }))
    snow.onBeforeCompile = (s) => {
      s.uniforms.snowTime = this.drift
      s.vertexShader = 'uniform float snowTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = mod(position + snowTime * vec3(0.07, -0.11, 0.03) - cameraPosition + 12.0, 24.0) - 12.0 + cameraPosition;
  if (transformed.y > -0.1) transformed.y -= 24.0;`)
      s.fragmentShader = s.fragmentShader.replace('#include <map_particle_fragment>', 'if (distance(gl_PointCoord, vec2(0.5)) > 0.5) discard;') // round, not square
    }
    snow.customProgramCacheKey = () => 'snow'
    this.snow = new T.Points(cloud, snow)

    this.sand.frustumCulled = this.snow.frustumCulled = false
    this.solid.add(this.sand)
    this.group.add(this.solid, this.snow)
    this.group.visible = false
    scene.add(this.group)
  }

  private own<M extends T.Material>(m: M) {
    this.materials.add(m)
    return m
  }
  private instances(g: G, m: T.Material, n: number, parent: T.Object3D = this.solid) {
    this.geometries.add(g)
    const mesh = new T.InstancedMesh(g, m, n)
    // the colour buffer exists from the first frame, so the shader is built once
    for (let i = 0; i < n; i++) mesh.setColorAt(i, C.set(0xffffff))
    mesh.count = 0
    mesh.visible = mesh.frustumCulled = false
    parent.add(mesh)
    this.meshes.push(mesh)
    return mesh
  }

  /** Compiles what is here now and whatever loads later, off the frame, before anything of it is drawn */
  warm(ready: (o: T.Object3D) => Promise<unknown>) {
    this.ready = ready
    void ready(this.group)
    this.grow()
  }
  private async settle(meshes: T.Object3D[]) {
    const ready = this.ready
    if (ready) await Promise.all(meshes.map(ready))
  }
  private file(url: string) {
    let f = this.files.get(url)
    if (!f) this.files.set(url, (f = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url).then(({ scene }) => (scene.updateMatrixWorld(true), scene))))
    return f
  }
  private async stock() {
    const scene = await this.file(`/deep/reef-fish${this.low ? '-lod' : ''}.glb`), made: T.InstancedMesh[] = []
    if (this.gone) return
    let skin: T.Material | undefined
    for (const name of FISH) {
      const node = scene.getObjectByName(name), got = node && this.lift(node)
      if (!got) return
      const m = new T.InstancedMesh(got[0], (skin ??= moving(swims(got[1]))), 32)
      m.count = 0
      m.visible = m.frustumCulled = false
      this.group.add(m)
      made.push(m)
    }
    await this.settle(made)
    if (!this.gone) this.shoal = new Shoal(made, this.low ? .4 : 1)
  }
  /** Swaps what grows for the kits' shapes, a kind at a time */
  private grow() {
    this.stock().catch(() => {}) // no fish, then
    for (const key in KITS) {
      const [id, nodes, scale, sways] = KITS[key]
      this.file(`/deep/${id}${this.low ? '-lod' : ''}.glb`).then(async (scene) => {
        if (this.gone) return
        // a brain coral is a boulder already: smaller
        const size = (name: string) => Array<number>(3).fill(name === 'brain' ? scale * .62 : scale) as [number, number, number]
        const made = nodes.flatMap((name) => {
          const node = scene.getObjectByName(name), got = node && this.lift(node, undefined, sways)
          const tint = TINTS[name]
          if (got && tint) {
            // the whole kit shares one material, so the tint goes on a copy (which takes the mark of the water's tint, not the tint)
            const m = got[1].clone() as T.MeshStandardMaterial
            delete m.userData.deepTint
            m.color.setRGB(...tint)
            deepTint(this.own(m))
            got[1] = m
          }
          return got ? [this.instances(got[0].scale(...size(name)), got[1], key === 'tuft' ? 400 : 100)] : []
        })
        await this.settle(made)
        if (this.gone || !made.length) return
        const old = this.slots[key]
        if (old) old.mesh.count = 0
        this.slots[key] = { mesh: made[0], more: made, hinge: new T.Vector3(), swing: -1, dynamic: false, built: false }
        this.dirty = true
        const kind = ['branch', 'head', 'tuft'].indexOf(key)
        if (kind >= 0) this.dress?.(kind, made)
      }).catch(() => {}) // the built shapes stay
    }
  }

  private load(key: string) {
    const id = ASSETS[key]
    if (!id || !LISTED.includes(id) || this.asked.has(key)) return
    this.asked.add(key)
    // whole folder literals: the hosted build prefixes paths by their text
    const url = `${id.startsWith('chest-') ? '/props' : '/deep'}/${id}${this.low ? '-lod' : ''}.glb`
    this.file(url).then(async (scene) => {
      if (this.gone) return
      const base = scene.getObjectByName('base') ?? scene, lid = scene.getObjectByName('lid')
      const body = this.lift(base, lid), top = lid && this.lift(lid)
      const old = this.slots[key]
      if (!body || (old.lid && !top)) return
      const hinge = new T.Vector3()
      if (lid) hinge.setFromMatrixPosition(lid.matrixWorld).sub(P.setFromMatrixPosition(base.matrixWorld))
      const n = old.mesh.instanceMatrix.count
      // which way the lid lies from its hinge decides which way it lifts
      top?.[0].computeBoundingBox()
      const swing = top && top[0].boundingBox!.getCenter(P).z < 0 ? 1 : -1
      const mesh = this.instances(body[0], body[1], n), cover = top && this.instances(top[0], top[1], n)
      await this.settle(cover ? [mesh, cover] : [mesh])
      if (this.gone) return
      old.mesh.count = 0
      if (old.lid) old.lid.count = 0
      this.slots[key] = { mesh, lid: cover, hinge, swing, dynamic: old.dynamic, built: false }
      this.dirty = true
    }).catch(() => {}) // the built shape stays
  }
  /** A loaded node's meshes (less `skip`), relative to the node's own origin, as one geometry and its first material */
  private lift(node: T.Object3D, skip?: T.Object3D, sways = false): [G, T.Material] | undefined {
    const inverse = node.matrixWorld.clone().invert(), parts: G[] = []
    let material: T.Material | undefined
    node.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      for (let a: T.Object3D | null = o; a; a = a.parent) if (a === skip) return
      const g = o.geometry.clone() as G
      // quantized positions would clip under the node's transform
      for (const key of ['position', 'normal']) {
        const a = g.getAttribute(key)
        if (a) g.setAttribute(key, new T.BufferAttribute(Float32Array.from({ length: a.count * 3 }, (_, i) => a.getComponent((i / 3) | 0, i % 3)), 3))
      }
      parts.push(g.applyMatrix4(inverse.clone().multiply(o.matrixWorld)))
      material ??= o.material as T.Material
    })
    const g = parts.length > 1 ? mergeGeometries(parts) : parts[0]
    if (!g || !material) return
    if (sways) material = this.swayed(material.clone())
    deepTint(this.own(material))
    return [g, material]
  }

  /** What grows at a place and where its big shape stands: from the place's id alone, clear of the things it holds */
  private layout(a: DeepSite) {
    let out = this.layouts.get(a.id)
    if (out) return out
    const items: Item[] = (out = []), random = rand(seed(a.id))
    const held = deepThings(a.site).filter((t) => t.place === a.id)
    const add = (key: string, right: number, along: number, s: number, color = 0xffffff, sy = s, yaw = random() * tau) => {
      const p = step(step(a, a.yaw + tau / 4, right), a.yaw, along)
      if (a.kind === 'hole' && Math.hypot(right, along) < HOLE.r + .4) return
      if (held.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 1.3)) return
      items.push({ key, x: p.x, y: bare(p) - .05, z: p.z, yaw, s, sy, color })
    }
    const unique = slotOf(a)
    // ('clam' is also the giant clam's own slot: a bed has no big shape of its own)
    if (this.slots[unique] && !this.slots[unique].dynamic) items.push({ key: unique, x: a.x, y: a.kind === 'hole' ? PLAIN : a.y - .2, z: a.z, yaw: -a.yaw, s: 1, sy: 1, color: 0xffffff, ...(a.kind === 'wreck' && lie(a)) })
    if (a.squad === 'den' || a.squad === 'hoard') add('den', -a.r * .72, -a.r * .4, 1.2, 0xffffff, 1.2, -a.yaw + Math.PI / 2)
    const thin = this.low ? .4 : 1
    GROWS[a.kind].forEach((count, k) => {
      const key = KIT[k], colors = COLORS[key]
      for (let i = Math.round(count * thin); i > 0; i--) {
        const angle = random() * tau, big = random()
        // the middle stays clear for the swimmer; a blue hole's ledge lies outside its shaft
        const d = a.kind === 'hole' ? HOLE.r + .6 + random() * (a.r - HOLE.r) : a.r * (.35 + random() * .75)
        const s = key === 'stone' ? .25 + big * big * 1.1 : key === 'head' ? .3 + big * big * .8 : .6 + big * .8
        add(key, Math.sin(angle) * d, Math.cos(angle) * d, s, colors[Math.floor(random() * colors.length)])
      }
    })
    if (a.kind === 'maze')
      // three rings of tall grass, each with two ways through
      for (const [r, count] of [[3.2, 34], [6.4, 66], [9.6, 96]]) {
        const gap = random() * tau, n = Math.round(count * thin)
        for (let i = 0; i < n; i++) {
          const t = i / n * tau
          if (Math.cos((t - gap) * 2) > .84) continue
          const s = (this.low ? 2.4 : 1.8) + random() * .7
          add('tuft', Math.sin(t) * r + random() * .4, Math.cos(t) * r + random() * .4, s, COLORS.tuft[i % 2])
        }
      }
    this.layouts.set(a.id, out)
    return out
  }

  private put(mesh: T.InstancedMesh, x: number, y: number, z: number, yaw: number, s: number, sy: number, color: number, tip = 0, roll = 0) {
    const i = mesh.count
    if (i >= mesh.instanceMatrix.count) return -1
    mesh.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(tip, yaw, roll)), S.set(s, sy, s)))
    mesh.setColorAt(i, C.set(color))
    mesh.count = i + 1
    return i
  }
  /** A slot with its lid `angle` rad up */
  private lidded(slot: Slot, x: number, y: number, z: number, yaw: number, s: number, color: number, angle: number) {
    const i = this.put(slot.mesh, x, y, z, yaw, s, s, color)
    if (i < 0 || !slot.lid) return
    slot.mesh.getMatrixAt(i, M)
    M.multiply(N.makeTranslation(slot.hinge.x, slot.hinge.y, slot.hinge.z)).multiply(N.makeRotationX(slot.swing * angle))
    slot.lid.setMatrixAt(i, M)
    slot.lid.setColorAt(i, C.set(color))
    slot.lid.count = i + 1
  }
  private light(camera: T.Camera, x: number, y: number, z: number, w: number, color: number, power: number, h = w) {
    const i = this.sparks.count
    if (i >= this.sparks.instanceMatrix.count || power <= .01) return
    this.sparks.setMatrixAt(i, M.compose(P.set(x, y, z), camera.quaternion, S.set(w, h, 1)))
    this.sparks.setColorAt(i, C.set(color).multiplyScalar(power))
    this.sparks.count = i + 1
  }
  private rising(camera: T.Camera, x: number, y: number, z: number, time: number, n: number, rise: number) {
    for (let k = 0; k < n; k++) {
      const u = (time * .35 + k / n) % 1, wobble = this.still ? 0 : Math.sin(time * 3 + k * 2.1) * .12 * u, h = y + u * rise
      if (h < -.15) this.light(camera, x + wobble, h, z + wobble * .6, .035 + u * .06, 0xcdf6ff, .75 * (1 - u * u))
    }
  }

  private thing(sim: Simulation, t: Thing, camera: T.Camera, d: number, wet: boolean) {
    const time = sim.time, spent = t.state === 'spent', phase = t.x * 7 + t.z
    if (wet) {
      this.load(t.kind)
      const slot = this.slots[t.kind], coin = WARM_WOOD[t.kind]
      const open = t.open
      // spent things go dull
      const dull = spent ? 0x808890 : 0xffffff
      if (t.kind === 'sungold' && t.place === COURT) {
        // buried until the shark is free; it tips over to spill what it holds
        if (t.state === 'busy') return
        this.put(this.slots.bell.mesh, t.x, t.y + open * .25, t.z, -t.yaw, 1.3, 1.3, dull, open * 1.25)
        this.light(camera, t.x, t.y + .3, t.z, 1.2, 0xffc14d, open * (spent ? .2 : .6), .5)
      } else if (coin !== undefined) this.lidded(slot, t.x, t.y, t.z, -t.yaw, t.kind === 'strongbox' ? 1.2 : 1, slot.built ? (spent ? (coin >> 1) & 0x7f7f7f : coin) : dull, open * 1.9)
      else if (t.kind === 'clam') this.lidded(slot, t.x, t.y, t.z, -t.yaw, 1, dull, .08 + open * .95)
      else if (t.kind === 'oyster' && !slot.built) this.lidded(slot, t.x, t.y, t.z, -t.yaw, 1, dull, open) // the model is a group of three already
      else if (t.kind === 'oyster')
        for (let k = 0; k < 3; k++) {
          const a = t.yaw + k * 2.2, r = k ? .34 : 0
          this.lidded(slot, t.x + Math.sin(a) * r, t.y + (k ? 0 : .06), t.z - Math.cos(a) * r, -a, k ? .2 : .3, slot.built ? (spent ? 0x565a58 : 0xa4a698) : dull, k ? 0 : open)
        }
      // the air bell is the dome of trapped air, up under the arch
      else this.put(slot.mesh, t.x, t.kind === 'airbell' ? t.y + 1.5 : t.y, t.z, -t.yaw, 1, 1, dull)
      if (t.kind === 'airbell') {
        this.rising(camera, t.x, t.y + .2, t.z, time, this.low ? 3 : 7, 2.8)
        this.light(camera, t.x, t.y + 3.1, t.z, 1.1, 0x9fe8ee, .3, .35)
      } else if (t.kind === 'vent') this.rising(camera, t.x, t.y + .8, t.z, time + phase, this.low ? 4 : 9, 4)
      else if (t.kind === 'conch') this.light(camera, t.x, t.y + 1, t.z, .9, 0xffc14d, Math.max(t.open, spent ? .15 : 0) * .85)
      else if (t.kind === 'ray' && t.state === 'busy')
        // the sand puff before it strikes
        for (let k = 0; k < 6; k++) {
          const a = k / 6 * tau, r = .4 + t.open * 1.6
          this.light(camera, t.x + Math.sin(a) * r, t.y + .15 + t.open * .5, t.z + Math.cos(a) * r, .3 + t.open * .4, 0xc9b489, .6)
        }
    }
    if (t.state !== 'ready' || d > GLINT || t.kind === 'vent' || t.kind === 'airbell' || t.kind === 'ray') return
    // from above the water the glint lies on the swell, over the thing
    const above = camera.position.y > 0, y = above ? sim.surface(t) + .15 : t.y + (t.kind === 'conch' ? 2 : 1)
    const beat = this.still ? .8 : .55 + .45 * Math.max(0, Math.sin(time * 2.4 + phase))
    const size = (.1 + d * .007) * beat, color = t.kind === 'oyster' ? 0xe8f6ff : t.kind === 'clam' ? 0x7fd8ff : 0xffcf4a
    this.light(camera, t.x, y, t.z, size * 2.6, color, beat, size * .35)
    this.light(camera, t.x, y, t.z, size * .35, color, beat, size * 2.6)
  }

  sync(sim: Simulation, _dt: number, camera: T.Camera) {
    this.group.visible = !sim.below
    if (sim.below) return
    const j = sim.j, deep = sim.deep, eye = camera.position, wet = sim.swimming || sim.diving || eye.y < 0
    this.still = !j.settings.motion
    deepClock.value = sim.time
    this.sway.value = this.still ? 0 : 1
    this.drift.value = this.still ? 0 : sim.time
    this.solid.visible = wet
    this.snow.visible = eye.y < -.2
    this.shoal?.sync(sim)
    this.sparks.count = this.shafts.count = 0
    for (const key in this.slots) {
      const slot = this.slots[key]
      if (!slot.dynamic) continue
      slot.mesh.count = 0
      if (slot.lid) slot.lid.count = 0
    }

    const near = this.near
    near.length = 0
    for (const a of deep.near) if (Math.hypot(a.x - j.x, a.z - j.z) < REACH + a.r) near.push(a)
    let same = !this.dirty && near.length === this.shown.length
    for (let i = 0; same && i < near.length; i++) same = near[i].id === this.shown[i].id
    if (wet && !same) {
      this.dirty = false
      this.near = this.shown
      this.shown = near
      for (const key in this.slots) if (!this.slots[key].dynamic) for (const m of this.slots[key].more ?? [this.slots[key].mesh]) m.count = 0
      this.hole.value.set(0, 0, 0)
      for (const a of near) {
        if (a.kind === 'hole') this.hole.value.set(a.x, a.z, HOLE.r)
        this.load(slotOf(a))
        this.layout(a).forEach((o, i) => {
          const slot = this.slots[o.key]
          // a kit brings its own colours: the built shape's only tints it
          const mesh = slot?.more ? slot.more[i % slot.more.length] : slot?.mesh, fit = slot?.more ? under(mesh.geometry, o.y, o.sy) / o.sy : 1
          if (slot) this.put(mesh, o.x, o.y, o.z, o.yaw, o.s * fit, o.sy * fit, slot.more ? C.set(o.color).lerp(WHITE, .72).getHex() : o.color, o.tip, o.roll)
        })
      }
    }

    for (const t of deep.things) {
      const d = Math.hypot(t.x - j.x, t.z - j.z)
      if (d < REACH) this.thing(sim, t, camera, d, wet)
    }

    if (wet) {
      this.sand.position.set(j.x, PLAIN - .04, j.z)
      for (const a of deep.near)
        if (a.kind === 'whalefall' && Math.hypot(a.x - j.x, a.z - j.z) < REACH)
          for (let k = 0; k < 6; k++) this.light(camera, a.x + Math.sin(k * 2.4) * (1 + k * .5), a.y + .3, a.z + Math.cos(k * 2.4) * (1 + k * .5), .5, 0xffa23c, .4, .2)
      if (deep.boss) this.tooth(deep.boss, camera)
      for (const c of deep.ink) {
        const s = c.r * clamp((c.total - c.left) * 3) * clamp(c.left)
        // soft puffs that turn to the eye and roll slowly apart
        for (let k = 0; k < 16; k++) {
          const mesh = this.slots.ink.mesh, i = mesh.count
          if (i >= mesh.instanceMatrix.count) break
          const u = k / 16, turn = k * 2.4 + (this.still ? 0 : (c.total - c.left) * .25), out = Math.sqrt(u) * s * .75, w = s * (.36 + .2 * Math.sin(k * 1.7) ** 2)
          mesh.setMatrixAt(i, M.compose(P.set(c.x + Math.sin(turn) * out, c.y + (.35 + .3 * Math.sin(k * 5.1)) * s, c.z + Math.cos(turn) * out), camera.quaternion, S.set(w, w, 1)))
          mesh.setColorAt(i, WHITE)
          mesh.count = i + 1
        }
      }
      this.shine(sim, camera)
    }
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    }
  }

  /** The bell swung wide on a sweep (his model carries it the rest of the time), the ring of that sweep, and the scars before a charge */
  private tooth(b: OldTooth, camera: T.Camera) {
    if (b.act === 'gone' || b.act === 'freed') return
    const fx = Math.sin(b.yaw), fz = -Math.cos(b.yaw)
    // where the bell is, and where its chain is made fast
    const hx = b.x + fx * 1.6, hy = b.y - .1, hz = b.z + fz * 1.6
    let x = hx - fx * .5, y = hy - 1.7, z = hz - fz * .5, swing = 0
    if (b.act === 'toll') swing = Math.sin(b.t * 11) * .8
    else if (b.act === 'sweep') {
      const a = b.t * 4.5, r = Math.min(6, .5 + b.t * 7)
      ;(x = b.x + Math.sin(a) * r), (y = b.y - .6), (z = b.z + Math.cos(a) * r)
      for (let k = 0; k < 24; k++) this.light(camera, b.x + Math.sin(k / 24 * tau) * 6, b.y - .5, b.z + Math.cos(k / 24 * tau) * 6, .22, 0xffb04a, .7)
    }
    if (b.act === 'sweep') {
      this.put(this.slots.bell.mesh, x, y, z, -b.yaw, 1, 1, 0xffffff)
      const link = this.slots.chain.mesh
      A.set(x, y + 1, z)
      B.set(hx - x, hy - y - 1, hz - z)
      const len = B.length()
      link.setMatrixAt(0, M.compose(A, Q.setFromUnitVectors(UP, B.divideScalar(len || 1)), S.set(1, len, 1)))
      link.count = 1
    }
    if (b.act === 'toll') this.light(camera, x, y + .4, z, .9, 0xffd27a, .35 + .35 * Math.abs(swing))
    if (b.scars > 0)
      for (let i = -1; i <= 1; i++) {
        // drawn on the near side of the body, or the shark would hide it
        A.set(b.x + fx * i * 1.7, b.y + .5, b.z + fz * i * 1.7)
        B.copy(camera.position).sub(A).setLength(1.3).add(A)
        this.light(camera, B.x, B.y, B.z, .35 + b.scars * .8, 0xff5a24, .3 + .7 * b.scars, .18 + b.scars * .3)
      }
  }

  /** Shafts of light in the top band, each fixed to its own cell of the sea */
  private shine(sim: Simulation, camera: T.Camera) {
    const eye = camera.position, day = clamp(Math.sin((sim.j.hour - 6) / 13 * Math.PI) * 1.6)
    const depth = clamp(1 + (eye.y + 3) / 7)
    if (eye.y >= 0 || day * depth <= .02) return
    const cu = Math.floor(eye.x / 11), cv = Math.floor(eye.z / 11), turn = Math.atan2(camera.matrixWorld.elements[8], camera.matrixWorld.elements[10])
    for (let i = 0; i < this.shafts.instanceMatrix.count; i++) {
      const u = cu + CELLS[i][0], v = cv + CELLS[i][1]
      const x = (u + noise(u, v, 1)) * 11, z = (v + noise(u, v, 2)) * 11, d = Math.hypot(x - eye.x, z - eye.z)
      const shimmer = this.still ? .8 : .65 + .35 * Math.sin(sim.time * .7 + noise(u, v, 3) * tau)
      // none right against the eye: it would wash the screen
      const power = .16 * day * depth * shimmer * clamp((28 - d) / 12) * clamp((d - 2) / 5)
      this.shafts.setMatrixAt(i, M.compose(P.set(x, 0, z), Q.setFromEuler(E.set(0, turn, .24)), S.set(.6 + noise(u, v, 4) * 1.6, 1, 1)))
      this.shafts.setColorAt(i, C.set(0xaef2ee).multiplyScalar(power))
      this.shafts.count = i + 1
    }
  }

  dispose() {
    this.gone = true
    this.scene.remove(this.group)
    for (const mesh of [...this.meshes, ...(this.shoal?.meshes ?? [])]) mesh.dispose()
    for (const g of this.geometries) g.dispose()
    for (const m of this.materials) {
      for (const v of Object.values(m)) if (v instanceof T.Texture) v.dispose()
      m.dispose()
    }
    this.layouts.clear()
  }
}
