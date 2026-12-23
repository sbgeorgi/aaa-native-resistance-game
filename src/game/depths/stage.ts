// The temple as built from its Plan: stone shell, carved kit, dressing and flames. Everything static goes into chunked
// meshes so what is behind a wall is culled; moving things (gates, traps, rites, chests) are depths/fx.ts.
import * as T from 'three'
import { batch, install } from '../village'
import { D, FLOOR, GATE, OX, OZ, PIT, SOLID, W, type Room } from '../dungeon-plan'
import type { Dungeon } from '../dungeon'
import type { Point } from '../world'
import type { Simulation } from '../simulation'
import { propInstances, thin as lighten, type DepthAssets, type PropPart } from './assets'
import { fieldLit, glow } from './light'
import { stone } from './materials'
import type { DepthTheme } from './themes'

const WALL = 8.5 // metres from the floor to the ceiling
const CHUNK = 34
const hash = (a: number, b = 0) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return v - Math.floor(v)
}
const noise = (x: number, y: number) => {
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b)
  return T.MathUtils.lerp(T.MathUtils.lerp(hash(i, j), hash(i + 1, j), u), T.MathUtils.lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v)
}
const at = (x: number, y: number, z: number, yaw = 0, s = 1) =>
  new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw), new T.Vector3(s, s, s))

type Bin = { material: T.Material; p: number[]; uv: number[]; rise: number[]; idx: number[]; keys: Map<string, number> }

/** Triangles gathered by material and by floor square. uv is in metres, rise is the height above the floor. */
class Mesher {
  private bins = new Map<string, Bin>()
  /** so few triangles that a draw per floor square costs more than culling saves */
  whole = new Set<T.Material>()
  bin(material: T.Material, x: number, z: number) {
    const key = this.whole.has(material) ? material.uuid : `${material.uuid}:${Math.floor(x / CHUNK)}:${Math.floor(z / CHUNK)}`
    let b = this.bins.get(key)
    if (!b) this.bins.set(key, (b = { material, p: [], uv: [], rise: [], idx: [], keys: new Map() }))
    return b
  }
  /** Vertices with the same position and group are shared, so a straight run of wall shades smoothly. */
  v(b: Bin, x: number, y: number, z: number, u: number, v: number, rise: number, group: number) {
    const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)},${group}`
    let n = b.keys.get(key)
    if (n === undefined) {
      b.keys.set(key, (n = b.p.length / 3))
      b.p.push(x, y, z)
      b.uv.push(u, v)
      b.rise.push(rise)
    }
    return n
  }
  /** Any primitive, box mapped in metres. `base` is the floor under it; v counts from `v0`. */
  add(material: T.Material, geometry: T.BufferGeometry, matrix: T.Matrix4, base: number, v0 = base) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    g.applyMatrix4(matrix)
    const p = g.attributes.position, c = new T.Vector3().setFromMatrixPosition(matrix), b = this.bin(material, c.x, c.z)
    const q = [new T.Vector3(), new T.Vector3(), new T.Vector3()], e = new T.Vector3(), n = new T.Vector3()
    for (let i = 0; i < p.count; i += 3) {
      q.forEach((v, k) => v.fromBufferAttribute(p, i + k))
      n.subVectors(q[2], q[1]).cross(e.subVectors(q[0], q[1]))
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z)
      for (const v of q) {
        b.idx.push(b.p.length / 3)
        b.p.push(v.x, v.y, v.z)
        if (ay >= ax && ay >= az) b.uv.push(v.x, v.z)
        else b.uv.push(ax > az ? v.z : v.x, v.y - v0)
        b.rise.push(v.y - base)
      }
    }
    g.dispose()
  }
  /** A curved primitive kept indexed, so it shades smooth. su, sv: its size in metres. */
  soft(material: T.Material, geometry: T.BufferGeometry, matrix: T.Matrix4, base: number, su: number, sv: number) {
    const g = geometry.applyMatrix4(matrix)
    const p = g.attributes.position, uv = g.attributes.uv, b = this.bin(material, p.getX(0), p.getZ(0)), from = b.p.length / 3
    for (let i = 0; i < p.count; i++) {
      b.p.push(p.getX(i), p.getY(i), p.getZ(i))
      b.uv.push(uv.getX(i) * su, uv.getY(i) * sv)
      b.rise.push(p.getY(i) - base)
    }
    for (const i of g.index!.array) b.idx.push(from + i)
    g.dispose()
  }
  build(into: T.Object3D, shadows: (m: T.Material) => boolean) {
    for (const b of this.bins.values()) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3))
      g.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2))
      g.setAttribute('rise', new T.Float32BufferAttribute(b.rise, 1))
      g.setIndex(b.idx)
      g.computeVertexNormals()
      g.computeBoundingSphere()
      const mesh = new T.Mesh(g, b.material)
      mesh.receiveShadow = true
      mesh.castShadow = shadows(b.material)
      mesh.matrixAutoUpdate = false
      into.add(mesh)
    }
  }
}

/** A wall face seen from the open cell: (x, z) is its start, (tx, tz) runs along it, (nx, nz) points out of the stone. */
type Edge = { x: number; z: number; tx: number; tz: number; nx: number; nz: number; cell: number }
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
function edges(plan: Dungeon['plan'], from: (t: number) => boolean, to: (t: number) => boolean) {
  const list: Edge[] = []
  for (let k = 0; k < D; k++)
    for (let i = 0; i < W; i++) {
      const n = k * W + i
      if (!from(plan.grid[n])) continue
      for (const [dx, dz] of SIDES) {
        const x = i + dx, z = k + dz
        if (!to(x < 0 || z < 0 || x >= W || z >= D ? SOLID : plan.grid[z * W + x])) continue
        const nx = -dx, nz = -dz, tx = nz, tz = -nx
        list.push({ x: OX + i + 0.5 + dx * 0.5 - tx * 0.5, z: OZ + k + 0.5 + dz * 0.5 - tz * 0.5, tx: tx + 0, tz: tz + 0, nx: nx + 0, nz: nz + 0, cell: n })
      }
    }
  return list
}
/** The mitre at every grid corner a wall run touches: proud mouldings stay closed round bends. */
function corners(list: Edge[]) {
  const map = new Map<string, Map<string, [number, number]>>()
  for (const e of list)
    for (const s of [0, 1]) {
      const key = `${e.x + e.tx * s},${e.z + e.tz * s}`
      let m = map.get(key)
      if (!m) map.set(key, (m = new Map()))
      m.set(`${e.nx},${e.nz}`, [e.nx, e.nz])
    }
  return (x: number, z: number) => {
    let a = 0, b = 0
    for (const [nx, nz] of map.get(`${x},${z}`)?.values() ?? []) (a += nx), (b += nz)
    return [a, b] as const
  }
}

/** [height, proud of the face, roughness] from low to high */
type Row = readonly [number, number, number]
function profile(low: boolean): { lower: Row[]; upper: Row[] } {
  return low
    ? {
        lower: [[-1, 0, 0], [0, 0.14, 0], [0.42, 0.14, 0], [0.45, 0, 0], [2.66, 0.1, 0]],
        upper: [[3.6, 0.1, 0], [3.7, 0.18, 0], [3.98, 0.18, 0], [4.02, 0, 0.3], [WALL + 0.1, 0, 1]],
      }
    : {
        lower: [[-1, 0, 0], [0, 0.14, 0], [0.42, 0.14, 0], [0.45, 0, 0.15], [0.95, 0, 1], [1.55, 0, 0.8], [2.15, 0, 1], [2.62, 0, 0.2], [2.66, 0.1, 0]],
        upper: [[3.6, 0.1, 0], [3.7, 0.19, 0], [3.98, 0.19, 0], [4.03, 0, 0.3], [4.8, 0, 1.2], [5.7, 0, 1.6], [6.7, 0, 1.3], [7.6, 0, 1.7], [WALL + 0.1, 0, 1]],
      }
}

/** Round rooms are cut from square cells: their walls are pushed out to one true circle, eased off at doorways. */
function rounding(plan: Dungeon['plan']) {
  const doorway = (x: number, z: number) => Math.min(...plan.links.map((l) => Math.hypot(Math.max(l.x0 - x, 0, x - l.x1), Math.max(l.z0 - z, 0, z - l.z1))))
  return {
    doorway,
    of: (cell: number) => {
      const o = plan.owner[cell]
      return o >= 0 && o < 1000 && plan.rooms[o].round ? plan.rooms[o] : undefined
    },
    /** (x, z) moved out to the circle: how far it got (0..1) and the way in from there */
    snap(r: Room, x: number, z: number) {
      const dx = x - r.x, dz = z - r.z, d = Math.hypot(dx, dz) || 1
      const w = T.MathUtils.clamp((doorway(x, z) - 0.2) / 1.6, 0, 1)
      const to = d + Math.max(0, r.w / 2 + 0.7 - d) * w
      return { x: r.x + (dx / d) * to, z: r.z + (dz / d) * to, w, ix: -dx / d, iz: -dz / d, angle: Math.atan2(dx, dz) * (r.w / 2) }
    },
  }
}

function wallSheet(m: Mesher, material: T.Material, e: Edge, rows: readonly Row[], corner: ReturnType<typeof corners>, base: (x: number, z: number) => number, cols: number, vOf?: (h: number) => number, round?: (x: number, z: number) => ReturnType<ReturnType<typeof rounding>['snap']>) {
  const bin = m.bin(material, e.x, e.z), group = e.nx + e.nz * 3
  const ids = rows.map(([h, proud, rough]) =>
    Array.from({ length: cols + 1 }, (_, i) => {
      const s = i / cols, px = e.x + e.tx * s, pz = e.z + e.tz * s
      const [ix, iz] = i === 0 || i === cols ? corner(px, pz) : [e.nx, e.nz]
      const y = base(px, pz) + h
      const c = round?.(px, pz), on = c && c.w > 0.5
      // two octaves: broad bulges with a broken surface on them
      const bulge = (o: number) => (noise(px * 0.9 + h * 0.8 + o, pz * 0.9 - h * 0.6) - 0.62) * 0.34 + (noise(px * 2.7 + h * 2.2 + o, pz * 2.7) - 0.5) * 0.13
      const k = c ? rough * (1 - 0.8 * c.w) : rough, wx = c ? c.x : px, wz = c ? c.z : pz
      const inx = c ? T.MathUtils.lerp(ix, c.ix, c.w) : ix, inz = c ? T.MathUtils.lerp(iz, c.iz, c.w) : iz
      const x = wx + inx * proud + (k ? bulge(3) * k : 0), z = wz + inz * proud + (k ? bulge(11) * k : 0)
      // one smoothing group round the circle, or every step of the grid shows as a fold
      return m.v(bin, x, y, z, on ? c.angle : px * e.tx + pz * e.tz, vOf ? vOf(h) : y, h, on ? 9 : group)
    }),
  )
  for (let j = 0; j + 1 < rows.length; j++)
    for (let i = 0; i < cols; i++) {
      const a = ids[j][i], b = ids[j][i + 1], c = ids[j + 1][i], d = ids[j + 1][i + 1]
      bin.idx.push(a, b, d, a, d, c)
    }
}

function quad(m: Mesher, material: T.Material, v: readonly (readonly [number, number, number])[], rise: number, group: number) {
  const b = m.bin(material, v[0][0], v[0][2])
  const [a, c, d, e] = v.map(([x, y, z]) => (Math.abs(group) === 1 ? m.v(b, x, y, z, x, z, rise, group) : m.v(b, x, y, z, x + z, y, rise, group)))
  b.idx.push(a, c, d, a, d, e)
}

// Nothing is built beyond the walls, so the cut and the boom looked past them into a flat sheet of the clear colour. Dark
// rock lies over every solid square and far round the plan, just under the nearest floor, merged into row runs
function bedrock(m: Mesher, material: T.Material, plan: Dungeon['plan']) {
  const M = 40, w = W + M * 2, d = D + M * 2
  const y = new Float64Array(w * d), far = new Int32Array(w * d).fill(-1), queue: number[] = []
  const cell = (n: number) => {
    const i = (n % w) - M, k = Math.floor(n / w) - M
    return i < 0 || k < 0 || i >= W || k >= D ? SOLID : plan.grid[k * W + i]
  }
  for (let n = 0; n < w * d; n++) {
    const t = cell(n)
    if (t === SOLID || t === PIT) continue
    y[n] = plan.floor({ x: OX - M + (n % w) + 0.5, z: OZ - M + Math.floor(n / w) + 0.5 })
    far[n] = 0
    queue.push(n)
  }
  // outward from the floor, ring by ring: each solid square takes the lowest floor among its nearest
  for (let q = 0; q < queue.length; q++) {
    const n = queue[q]
    for (const j of [n % w ? n - 1 : -1, n % w < w - 1 ? n + 1 : -1, n - w, n + w]) {
      if (j < 0 || j >= w * d || cell(j) !== SOLID) continue
      if (far[j] < 0) (far[j] = far[n] + 1), (y[j] = y[n]), queue.push(j)
      else if (far[j] === far[n] + 1) y[j] = Math.min(y[j], y[n])
    }
  }
  const top = (n: number) => (cell(n) === SOLID ? Math.round(y[n] * 10) / 10 - 0.25 : null)
  for (let k = 0; k < d; k++)
    for (let i = 0, j = 1; i < w; i = j++) {
      const h = top(k * w + i)
      if (h === null) continue
      while (j < w && top(k * w + j) === h) j++
      const x0 = OX - M + i, x1 = OX - M + j, z = OZ - M + k
      quad(m, material, [[x0, h, z], [x0, h, z + 1], [x1, h, z + 1], [x1, h, z]], 3, 1)
    }
}

function floors(m: Mesher, material: T.Material, ceiling: T.Material, plan: Dungeon['plan']) {
  const stair = (x: number, z: number) => {
    const n = plan.at(x, z), l = n < 0 ? undefined : plan.links[plan.owner[n] - 1000]
    return l && Math.abs(l.h1 - l.h0) > 0.05 && Math.abs(plan.high[n] - l.h0) > 0.01 && Math.abs(plan.high[n] - l.h1) > 0.01 ? l : undefined
  }
  // on a stair the tread under (x, z); elsewhere the floor the hero walks
  const tread = (x: number, z: number) => {
    const l = stair(x, z)
    const cz = l && l.dir === 0 ? (Math.floor((z - OZ) * 3) + 0.5) / 3 + OZ : z, cx = l && l.dir !== 0 ? (Math.floor((x - OX) * 3) + 0.5) / 3 + OX : x
    const y = plan.floor({ x: cx, z: cz })
    return l ? l.h0 + Math.round((y - l.h0) / 0.17) * 0.17 : y
  }
  for (let k = 0; k < D; k++)
    for (let i = 0; i < W; i++) {
      const t = plan.grid[k * W + i]
      if (t === SOLID) continue
      const x = OX + i, z = OZ + k
      const corner = (cx: number, cz: number) => [cx, plan.floor({ x: cx, z: cz }) + WALL, cz] as const
      quad(m, ceiling, [corner(x, z), corner(x + 1, z), corner(x + 1, z + 1), corner(x, z + 1)], WALL, -1)
      if (t === PIT) continue
      const l = stair(x + 0.5, z + 0.5)
      if (!l) {
        const p = (cx: number, cz: number) => [cx, plan.floor({ x: cx, z: cz }), cz] as const
        quad(m, material, [p(x, z), p(x, z + 1), p(x + 1, z + 1), p(x + 1, z)], 0.5, 1)
        continue
      }
      const along = l.dir === 0
      for (let s = 0; s < 3; s++) {
        const a = s / 3, b = (s + 1) / 3
        const [x0, x1, z0, z1] = along ? [x, x + 1, z + a, z + b] : [x + a, x + b, z, z + 1]
        const y = tread((x0 + x1) / 2, (z0 + z1) / 2)
        quad(m, material, [[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], 0.5, 1)
        // the riser to the next tread, and to a landing behind the first
        for (const end of s === 0 ? [1, 0] : [1]) {
          const ex = along ? x + 0.5 : end ? x1 : x0, ez = along ? (end ? z1 : z0) : z + 0.5
          const ox = along ? ex : ex + (end ? 0.1 : -0.1), oz = along ? ez + (end ? 0.1 : -0.1) : ez
          if (plan.tile(ox, oz) === SOLID || plan.tile(ox, oz) === PIT || (!end && stair(ox, oz))) continue
          const other = tread(ox, oz)
          if (Math.abs(other - y) < 0.02) continue
          const hi = Math.max(y, other), lo = Math.min(y, other)
          // faces the lower side
          const toward = (other < y) === (end === 1) ? 1 : -1
          const p: readonly (readonly [number, number, number])[] = along
            ? [[x0, lo, ez], [x1, lo, ez], [x1, hi, ez], [x0, hi, ez]]
            : [[ex, lo, z1], [ex, lo, z0], [ex, hi, z0], [ex, hi, z1]]
          quad(m, material, toward > 0 ? p : [p[1], p[0], p[3], p[2]], 0.25, along ? 2 : 4)
        }
      }
    }
}

/** What a model is sized by: its height, but a flat one (a fire pit, a fallen root) counts its spread so it stays its size. */
const bounds = (parts: readonly PropPart[]) => {
  const box = new T.Box3(), one = new T.Box3()
  for (const p of parts) {
    p.geometry.computeBoundingBox()
    box.union(one.copy(p.geometry.boundingBox!).applyMatrix4(p.matrix))
  }
  return { size: Math.max(0.01, box.max.y - box.min.y, (box.max.x - box.min.x) / 1.8, (box.max.z - box.min.z) / 1.8), foot: box.min.y }
}
/** Stands a model with its lowest point on y, whatever its origin. */
const stand = (parts: readonly PropPart[], x: number, y: number, z: number, yaw: number, h: number) => {
  const { size, foot } = bounds(parts)
  return at(x, y - (foot * h) / size, z, yaw, h / size)
}

/**
 * Instanced props keep only what the eye can reach: each mesh holds its whole list and is packed again when the camera
 * moves. Small things end sooner than tall ones; phones end everything sooner.
 */
function culled(meshes: readonly T.InstancedMesh[], low: boolean) {
  const sets = meshes.map((mesh) => {
    const all = mesh.instanceMatrix.array.slice() as Float32Array, geometry = mesh.geometry, m = new T.Matrix4()
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    const balls = Array.from({ length: mesh.count }, (_, i) => geometry.boundingSphere!.clone().applyMatrix4(m.fromArray(all, i * 16)))
    const wide = Math.max(0, ...balls.map((b) => b.radius)), far = wide > 1 ? (low ? 26 : 50) : wide > 0.45 ? (low ? 15 : 32) : low ? 12 : 20 // a goblet is a few pixels beyond that, and still a draw
    mesh.frustumCulled = false
    return { mesh, all, balls, far }
  })
  const view = new T.Matrix4(), frustum = new T.Frustum()
  return {
    sets,
    run(camera: T.Camera) {
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
      for (const { mesh, all, balls, far } of sets) {
        const to = mesh.instanceMatrix.array as Float32Array
        let n = 0
        balls.forEach((b, i) => {
          const d = b.center.distanceTo(camera.position) - b.radius
          if (d > far || (d > 6 && !frustum.intersectsSphere(b))) return
          to.set(all.subarray(i * 16, i * 16 + 16), n++ * 16)
        })
        mesh.count = n
        mesh.visible = n > 0
        mesh.instanceMatrix.needsUpdate = true
      }
    },
  }
}

/** Places of props and stones, gathered per model and floor square. */
class Scatter {
  private sets = new Map<string, { parts: PropPart[]; places: T.Matrix4[]; tall: boolean }>()
  put(key: string, parts: PropPart[] | undefined, x: number, y: number, z: number, yaw: number, h: number) {
    if (!parts) return
    const k = `${key}:${Math.floor(x / CHUNK)}:${Math.floor(z / CHUNK)}`
    let s = this.sets.get(k)
    if (!s) this.sets.set(k, (s = { parts, places: [], tall: false }))
    s.tall ||= h > 1.2 // only what stands tall is worth a second pass for its shadow
    s.places.push(stand(parts, x, y, z, yaw, h))
  }
  build(into: T.Object3D) {
    const made: T.InstancedMesh[] = []
    for (const [key, { parts, places, tall }] of this.sets)
      for (const mesh of propInstances(parts, places)) {
        // the shadow pass is a second draw: not for gates flush to a wall (thin bars, never thinned) or a lamp's small parts
        mesh.castShadow = tall && !key.startsWith('inv-gate:') && (mesh.geometry.index ?? mesh.geometry.attributes.position).count >= 1500
        mesh.receiveShadow = true
        into.add(mesh)
        made.push(mesh)
      }
    return made
  }
}

const FLAME = {
  vertex: `attribute vec4 flame; varying vec2 v; varying float vSeed, vNear;
  void main() {
    v = position.xy; vSeed = fract(flame.x * 7.31 + flame.z * 3.77);
    vec4 mv = modelViewMatrix * vec4(flame.xyz, 1.);
    vNear = smoothstep(1.5, 8., -mv.z);
    mv.xy += position.xy * min(flame.w * mix(.45, 1., vNear), -mv.z * .07); // a near flame must not fill the screen
    mv.z += .25; // the halo must not be cut by the wall behind it
    gl_Position = projectionMatrix * mv;
  }`,
  // a pointed tongue: deep colour at the edge, bright inside, one small pale heart
  fragment: `uniform vec3 tint; uniform float time; varying vec2 v; varying float vSeed, vNear;
  void main() {
    float t = time * (2.1 + vSeed) + vSeed * 40.;
    vec2 p = v * vec2(4.6, 3.1) - vec2(0., .1);
    float up = clamp(p.y + .6, 0., 1.5);
    p.x += (sin(p.y * 2.6 - t * 4.) * .22 + sin(p.y * 6.3 - t * 7.) * .09) * up;
    p.y *= p.y > 0. ? .56 + .09 * sin(t * 5.3) : 1.5;
    float d = length(p * vec2(1. + max(p.y, 0.) * 1.8, 1.));
    float body = smoothstep(1., .72, d), inner = smoothstep(.75, .2, d);
    float core = smoothstep(.55, .1, length((p + vec2(0., .36)) * vec2(2.5, 1.7)));
    float r = length(v);
    float halo = pow(max(0., 1. - r), 2.6) * (.06 + .01 * sin(t * 7.));
    vec3 deep = tint * (tint * .75 + .25);
    vec3 col = deep * body * 1.25 + tint * inner * .7 + mix(tint, vec3(1.), .45) * core * .9;
    gl_FragColor = vec4(col * mix(.75, 1.2, vNear) + tint * halo * mix(.2, 1., vNear), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
}
/** A soft beam: brightest at its source and through its middle, gone toward the floor and the sides, and only a
 *  faint haze from across a room or through a door: `far` is the share left there. `door` is the flat lit doorway of the way out. */
function beamMaterial(color: number, strength: number, door = false, far = 0.8) {
  return new T.ShaderMaterial({
    defines: door ? { DOOR: '' } : {},
    uniforms: { tint: { value: new T.Color(color) }, time: glow.uNow, hero: glow.uHero, strength: { value: strength }, far: { value: far } },
    vertexShader: `varying vec2 v; varying vec3 n; varying vec3 e; varying vec3 w;
    void main() { v = uv; n = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position, 1.); e = -mv.xyz; w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 tint, hero; uniform float time, strength, far; varying vec2 v; varying vec3 n, e, w;
    void main() {
      float facing = abs(dot(normalize(n), normalize(e)));
      float motes = .78 + .22 * sin(w.x * 3.1 + w.y * .7 - time * .5) * sin(w.z * 2.3 + time * .31);
    #ifdef DOOR
      float shape = facing * facing * smoothstep(0., .35, v.y) * smoothstep(1., .7, v.y) * smoothstep(0., .25, v.x) * smoothstep(1., .75, v.x);
    #else
      float rays = .7 + .3 * sin(v.x * 37.699 + time * .21) * sin(v.x * 69.115 - time * .13);
      float shape = pow(facing, 3.5) * pow(smoothstep(.02, .95, v.y), 1.15) * smoothstep(1., .88, v.y) * rays
        * mix(1., far, smoothstep(4., 11., distance(w.xz, hero.xz)));
    #endif
      gl_FragColor = vec4(tint, smoothstep(1.5, 7., length(e)) * shape * motes * strength);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  })
}

/** Ripples for the standing water; made here, it needs no asset. */
function ripples() {
  const n = 64, data = new Uint8Array(n * n * 4)
  const h = (x: number, y: number) => Math.sin((x / n) * Math.PI * 6 + Math.sin((y / n) * Math.PI * 4)) + Math.sin((y / n) * Math.PI * 10 + (x / n) * Math.PI * 4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
    data.set([128 + (h(x - 1, y) - h(x + 1, y)) * 60, 128 + (h(x, y - 1) - h(x, y + 1)) * 60, 255, 255], (y * n + x) * 4)
  const t = new T.DataTexture(data, n, n)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.magFilter = t.minFilter = T.LinearFilter
  t.repeat.set(4, 4)
  t.needsUpdate = true
  return t
}

/** Falling water or lava: streaks that run down a sheet. */
function fallMaterial(color: T.Color, strength: number, lava = false) {
  return new T.ShaderMaterial({
    defines: lava ? { LAVA: '' } : {},
    uniforms: { tint: { value: color }, time: glow.uNow, strength: { value: strength }, uHero: glow.uHero, uCut: glow.uCut, uWall: glow.uWall },
    vertexShader: `varying vec2 v; varying vec3 w; void main() { v = uv; w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
    fragmentShader: `uniform vec3 tint; uniform float time, strength, uCut, uWall; uniform vec3 uHero; varying vec2 v; varying vec3 w;
    float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
    void main() {
      if (uCut > .5 && w.y > uHero.y - .2) { // nothing hangs between the lens and the hero (light.ts, CUT)
        vec2 to = uHero.xz - cameraPosition.xz, dir = to / max(length(to), .001), rel = w.xz - uHero.xz;
        float near = -dot(rel, dir);
        if (near > uWall || (near > .35 && abs(rel.x * dir.y - rel.y * dir.x) < 1.6)) discard;
      }
      float x = (w.x + w.z) * 4.3, y = w.y * .55 + time * 1.7;
      float streak = n(vec2(x, y)) * .65 + n(vec2(x * 2.7, y * 2.3)) * .35;
      float a = smoothstep(.22, .85, streak) * smoothstep(0., .12, v.x) * smoothstep(1., .88, v.x) * smoothstep(1., .9, v.y);
      gl_FragColor = vec4(tint * (.45 + streak), a * strength);
      #ifdef LAVA
      // thick and slow: warped clots under a dark crust, ragged at both edges
      vec2 p = vec2((w.x + w.z) * 1.5, w.y * .9 + time * .8);
      p += vec2(n(p * 1.7), n(p * 1.3 + 7.)) * 1.4;
      float hot = n(p) * .55 + n(p * 3.1) * .28 + n(p * vec2(11., 5.)) * .17; // the fine octave keeps a near fall from reading as one soft glow
      float edge = smoothstep(0., .34, v.x - (n(vec2(w.y * 1.6 + time * 1.3, 1.)) - .5) * .3) * smoothstep(1., .66, v.x + (n(vec2(w.y * 1.4 + time * 1.1, 9.)) - .5) * .3);
      gl_FragColor = vec4(mix(tint * .05, tint * .75, smoothstep(.42, .7, hot)), edge * smoothstep(1., .82, v.y));
      #endif
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: lava ? T.NormalBlending : T.AdditiveBlending,
  })
}

/** Rain: streaks that fall in a box kept round the camera, one draw. */
const RAIN = {
  vertex: `attribute vec3 seed; uniform float time; varying vec2 v; varying float a;
  void main() {
    vec3 box = vec3(24., 11., 24.), c = cameraPosition - vec3(0., 1., 0.);
    vec3 p = mod(seed * box - vec3(0., time * (10. + seed.x * 4.), 0.) - c, box) + c - box * .5;
    vec4 mv = viewMatrix * vec4(p, 1.);
    mv.xy += position.xy * vec2(.009, .3);
    v = position.xy; a = smoothstep(2., 5., -mv.z);
    gl_Position = projectionMatrix * mv;
  }`,
  fragment: `uniform vec3 tint; varying vec2 v; varying float a;
  void main() {
    gl_FragColor = vec4(tint, .42 * a * (1. - abs(v.x)) * (1. - v.y * v.y));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
}
/** Where a drop lands: a ring that opens and fades. */
const SPLASH = {
  vertex: `attribute vec4 spot; uniform float time; varying vec2 v; varying float k;
  void main() {
    k = fract(time * 1.4 + spot.w * 7.);
    float s = .03 + k * .17;
    v = position.xy;
    gl_Position = projectionMatrix * viewMatrix * vec4(spot.x + position.x * s, spot.y, spot.z - position.y * s, 1.);
  }`,
  fragment: `uniform vec3 tint; varying vec2 v; varying float k;
  void main() {
    float r = length(v);
    gl_FragColor = vec4(tint, smoothstep(.55, .8, r) * smoothstep(1., .85, r) * (1. - k) * .42);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
}

/** Standing water: moving ripples, a sheen at a low angle and hard little glints, so it reads in the dark. */
const FILM = {
  vertex: `varying vec3 w; void main() { w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
  fragment: `uniform vec3 tint; uniform float time; varying vec3 w;
  void main() {
    vec2 p = w.xz;
    float a = p.x * 1.7 + sin(p.y * 1.1 + time * .7) * 1.6 + time * .9, b = p.y * 2.3 + sin(p.x * .9 - time * .5) * 1.8 - time * .8, c = (p.x + p.y) * 3.9 + time * 1.7;
    vec3 n = normalize(vec3(cos(a) * .09 + cos(c) * .04, 1., cos(b) * .09 + cos(c) * .04));
    vec3 v = normalize(cameraPosition - w);
    float fres = pow(1. - max(dot(v, n), 0.), 3.);
    float line = pow(1. - abs(sin(a * .5) * sin(b * .5) + sin(c * .31) * .25), 12.);
    float glint = pow(max(dot(reflect(-v, n), normalize(vec3(.1, .55, -.83))), 0.), 260.);
    vec3 col = tint * (.16 + 1.5 * fres + .9 * line) + vec3(.9, .95, 1.) * glint * .3;
    gl_FragColor = vec4(col, clamp(.34 + fres * .5 + line * .22 + glint * .3, 0., .9));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
}

type Dress = {
  plan: Dungeon['plan']
  depth: DepthAssets
  theme: DepthTheme
  m: Mesher
  scatter: Scatter
  block(mat: T.Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw?: number, base?: number, v0?: number): void
  flame(x: number, y: number, z: number, size: number): void
  own<V extends { dispose(): void }>(v: V): V
  low: boolean
  site: number
  group: T.Group
  bronze: T.Material
  gold: T.Material
  wallMat: T.Material
  bandMat: T.Material
  carve(name: string, x: number, y: number, z: number, h: number, yaw: number, stood?: boolean): void
  disc(p: Point, radius: number): void
}

/**
 * What makes each temple itself: the great piece behind the warden's altar, the eight stations round his floor, what
 * hangs over him, and the thing that hangs over the middle of every hall. All of it stands on plan.stations (solid
 * there) or above head height.
 */
function dress({ plan, depth, theme, m, scatter, block, flame, own, low, site, group, bronze, gold, wallMat, bandMat, carve, disc }: Dress) {
  const std = (color: number, roughness: number, metalness: number, emissive = 0) => own(fieldLit(new T.MeshStandardMaterial({ color, roughness, metalness, emissive })))
  const iron = std(0x4a423c, 0.45, 0.75)
  const other =
    site === 2 ? own(stone(depth.wall, { low, scale: 1.1, tint: 0xe0ac78, overlay: theme.overlay, overTint: theme.overTint, wet: theme.wet * 0.4, bump: 2 })) // bark
    : site === 4 ? own(stone(depth.wall, { low, scale: 0.8, tint: 0xffe6e2, wet: 0.5, bump: 1.6 })) // salt: rose, veined, glinting
    : site === 5 ? own(new T.MeshBasicMaterial({ color: new T.Color(0xbfc4ff).multiplyScalar(1.6) })) // starlight
    : site === 6 ? own(stone(depth.wall, { low, scale: 1.4, tint: 0x6e6660, bump: 2.4 })) // basalt
    : gold
  const fall = site === 1 ? own(fallMaterial(new T.Color(0x6fb4c4), 0.75)) : site === 6 ? own(fallMaterial(new T.Color(1, 0.34, 0.05).multiplyScalar(1.5), 1, true)) : null
  const rain = site === 1 ? own(fallMaterial(new T.Color(0x86b8c8), 0.14)) : null
  const water = own(new T.MeshStandardMaterial({ color: new T.Color(theme.mist).multiplyScalar(0.9), roughness: 0.05, metalness: 0.5, transparent: true, opacity: 0.8, envMapIntensity: 2 }))
  const at3 = (x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) =>
    new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), new T.Vector3(sx, sy, sz))
  const seg = low ? 0.6 : 1
  const n = (k: number) => Math.max(5, Math.round(k * seg))

  // unit primitives, base at y = 0
  const prism = (sides: number, top: number) => own(new T.CylinderGeometry(top, 1, 1, sides).translate(0, 0.5, 0))
  const hex = prism(6, 0.92), tip = prism(6, 0.02), square = prism(4, 0.56).rotateY(Math.PI / 4), pin = prism(4, 0.02).rotateY(Math.PI / 4), five = prism(5, 0.42)
  const star = own(new T.OctahedronGeometry(1))
  const link = own(new T.TorusGeometry(0.13, 0.038, 4, n(8)).scale(1, 1.45, 1))
  const pipe = prism(n(10), 0.92)
  let aged: T.Material | undefined = site === 5 ? std(0x6e5230, 0.62, 0.55) : undefined, bore: T.Material | undefined
  /** A round organ pipe of aged bronze standing on its toe: foot, mouth with its pointed lip, body, collars, dark bore. */
  const organPipe = (x: number, y: number, z: number, r: number, h: number, yaw: number) => {
    aged ??= own(fieldLit(new T.MeshStandardMaterial({ color: 0x70503a, roughness: 0.36, metalness: 0.7 })))
    bore ??= own(fieldLit(new T.MeshStandardMaterial({ color: 0x0b0807, roughness: 0.95 })))
    const to = at3(x, y, z, 1, 1, 1, 0, yaw), foot = Math.min(h * 0.18, r * 2.4), seg = n(12)
    const part = (mat: T.Material, g: T.BufferGeometry, up: number) => m.soft(mat, g.translate(0, up, 0), to, y, Math.PI * 2 * r, h)
    // the seam of every round part is at the back
    const tube = (top: number, bottom: number, tall: number) => new T.CylinderGeometry(top, bottom, tall, seg, 1, true, Math.PI)
    const collar = (up: number, thick: number) => part(bronze, new T.TorusGeometry(r * 1.04, r * thick, 3, seg).rotateX(Math.PI / 2), up)
    part(aged, tube(r, r * 0.55, foot), foot / 2)
    part(aged, tube(r, r, h - foot), (foot + h) / 2)
    // the mouth: a dark slot, its lower lip, and the pointed lip pressed into the metal above it
    part(bore, new T.CylinderGeometry(r * 1.03, r * 1.03, r * 0.95, 6, 1, true, -0.85, 1.7), foot + r * 0.68)
    part(bronze, new T.CylinderGeometry(r * 1.1, r * 1.1, r * 0.22, 6, 1, true, -0.85, 1.7), foot + r * 0.2)
    part(bronze, new T.ConeGeometry(r * 0.7, r * 1.5, 4, 1, true).scale(1, 1, 0.22).translate(0, 0, r * 1.02), foot + r * 1.9)
    collar(foot - r * 0.1, 0.16)
    collar(h - r * 1.6, 0.1)
    collar(h, 0.18)
    part(bore, new T.CircleGeometry(r * 0.95, seg).rotateX(-Math.PI / 2), h - 0.02)
  }
  const ring = (mat: T.Material, x: number, y: number, z: number, R: number, r: number, rx = Math.PI / 2, ry = 0, rz = 0, arc = Math.PI * 2) =>
    m.soft(mat, new T.TorusGeometry(R, r, n(8), n(48), arc), at3(x, y, z, 1, 1, 1, rx, ry, rz), y - R, R * arc, Math.PI * 2 * r)
  const chain = (x: number, z: number, from: number, to: number, base: number) => {
    for (let y = from, k = 0; y > to; y -= 0.3, k++) m.add(iron, link, at3(x, y, z, 1, 1, 1, 0, k % 2 ? Math.PI / 2 : 0), base)
  }
  /** a tapering root or branch through the points */
  const limb = (pts: readonly (readonly [number, number, number])[], r0: number, r1: number, base: number, mat: T.Material = other) => {
    const curve = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p)))
    const along = n(16), around = n(7), g = new T.TubeGeometry(curve, along, 1, around)
    const p = g.attributes.position, c = new T.Vector3(), v = new T.Vector3()
    for (let i = 0; i <= along; i++) {
      curve.getPointAt(i / along, c)
      const r = T.MathUtils.lerp(r0, r1, i / along) * (1 + 0.22 * Math.sin(i * 2.3 + pts[0][0]))
      for (let j = 0; j <= around; j++) {
        const k = i * (around + 1) + j
        v.fromBufferAttribute(p, k).sub(c).multiplyScalar(r).add(c)
        p.setXYZ(k, v.x, v.y, v.z)
      }
    }
    m.soft(mat, g, new T.Matrix4(), base, curve.getLength(), 2)
  }
  const sheet = (mat: T.Material, x: number, y: number, z: number, w: number, h: number, yaw: number) => {
    const mesh = new T.Mesh(own(new T.PlaneGeometry(w, h).translate(0, h / 2, 0)), mat)
    mesh.position.set(x, y, z)
    mesh.rotation.y = yaw
    mesh.renderOrder = 3
    group.add(mesh)
  }
  const pool = (x: number, y: number, z: number, r: number) => {
    const mesh = new T.Mesh(own(new T.CircleGeometry(r, 32).rotateX(-Math.PI / 2)), water)
    mesh.position.set(x, y, z)
    group.add(mesh)
    ring(wallMat, x, y, z, r + 0.12, 0.2)
  }
  const put = (model: string, x: number, y: number, z: number, yaw: number, h: number) => scatter.put(model, depth.props[model], x, y, z, yaw, h) // shares its draw with the plan's own
  const cage = (x: number, y: number, z: number, top: number, k: number) => {
    for (let a = 0; a < 8; a++) m.add(iron, pipe, at3(x + Math.cos(a * 0.785) * 0.8, y, z + Math.sin(a * 0.785) * 0.8, 0.045, 1.8, 0.045), y - 2)
    for (const h of [0, 1.1, 1.8]) ring(iron, x, y + h, z, 0.8, 0.06)
    m.add(iron, tip, at3(x, y + 1.8, z, 0.85, 0.7, 0.85), y - 2)
    chain(x, z, top, y + 2.5, y - 2)
    if (!low) carve('SunRelief', x, y + 0.15, z, 1.05, k, true)
  }

  /** What hangs over (x, z) from the ceiling: `floor` is the floor there. */
  const hang = (x: number, z: number, floor: number, size: number, k: number) => {
    const top = floor + WALL, base = floor
    if (site === 2) {
      for (let a = 0; a < 6; a++) {
        const dx = Math.cos(a * 1.05 + k) * size * (0.3 + hash(a, k)), dz = Math.sin(a * 1.05 + k) * size * (0.3 + hash(k, a))
        limb([[x + dx, top + 0.1, z + dz], [x + dx * 0.55, top - 1.4 - hash(a, x), z + dz * 0.55], [x + dx * 0.7, top - 2.6 - hash(x, a) * 2, z + dz * 0.7]], 0.17, 0.015, base)
      }
    } else if (site === 4 || site === 6) {
      for (let a = 0; a < 9; a++) {
        const r = a ? size * (0.4 + hash(a, k)) : 0, h = a ? 0.6 + hash(a, x) * 1.6 : 2.8
        const q = site === 4 ? 0.62 : 1
        m.add(other, tip, at3(x + Math.cos(a * 2.4) * r, top + 0.05, z + Math.sin(a * 2.4) * r, (a ? 0.24 : 0.5) * q, h * q, (a ? 0.24 : 0.5) * q, Math.PI), base)
      }
    } else if (site === 5) {
      // under the roof beams and out of the camera's way: half size in the small rooms, dull banded bronze
      const R = size * (size > 2 ? 0.55 : 0.4), y = top - R - 0.5
      chain(x, z, top, y + R, base)
      for (const [rx, ry] of [[Math.PI / 2, 0], [0.5, 0.6], [0.2, -1]]) ring(aged!, x, y, z, R, 0.085, rx, ry)
      m.add(other, star, at3(x, y, z, 0.2), base)
    } else if (site === 7) {
      cage(x, floor + 4.3, z, top, k)
    } else if (site === 3) {
      for (let a = 0; a < 3; a++) {
        const px = x + Math.cos(a * 2.1 + k) * size * 0.7, pz = z + Math.sin(a * 2.1 + k) * size * 0.7, y = floor + 4.2 + hash(a, k) * 1.2
        chain(px, pz, top, y + 0.35, base)
        ring(bronze, px, y + 0.14, pz, 0.24, 0.05)
        flame(px, y + 0.3, pz, 0.6)
      }
    } else {
      // a lamp wheel: gilt ring on three chains, a cup of fire at each
      const y = floor + 5.2
      for (let a = 0; a < 3; a++) chain(x + Math.cos(a * 2.1 + k) * size, z + Math.sin(a * 2.1 + k) * size, top, y + 0.2, base)
      ring(site === 1 ? bronze : gold, x, y, z, size, 0.1)
      for (let a = 0; a < 6; a++) {
        const px = x + Math.cos(a * 1.047) * size, pz = z + Math.sin(a * 1.047) * size
        m.add(bronze, tip, at3(px, y + 0.1, pz, 0.16, 0.28, 0.16, Math.PI), base)
        if (a % 2 === 0) flame(px, y + 0.34, pz, 0.45)
      }
    }
  }

  const cube = own(new T.BoxGeometry(1, 1, 1)), coin = own(new T.CylinderGeometry(0.11, 0.11, 0.03, 7))
  const mound = own(new T.SphereGeometry(1, 11, 4, 0, Math.PI * 2, 0, Math.PI / 2))
  {
    const p = mound.attributes.position
    for (let i = 0; i < p.count; i++) {
      // lumps keyed by place, or the seam tears open
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (hash(Math.round(x * 40) || 0, Math.round(z * 40) || 0) - 0.5) * 0.45
      p.setXYZ(i, x * k, y * k, z * k)
    }
  }
  /** plunder: a lumpy bank of gold with loose coin round its foot */
  const heap = (x: number, y: number, z: number, r: number) => {
    m.add(gold, mound, at3(x, y, z, r, r * 0.55, r * 0.85, 0, x), y)
    for (let c = 0, all = low ? 16 : 46; c < all; c++) {
      const a = c * 2.4, d = Math.sqrt((c + 1) / all) * r * 1.5, up = Math.max(0, 1 - (d / r) ** 2)
      m.add(gold, coin, at3(x + Math.cos(a) * d, y + 0.02 + r * 0.55 * Math.sqrt(up), z + Math.sin(a) * d * 0.85, 1, 1, 1, (hash(c, x) - 0.5) * 0.9, a, (hash(c, z) - 0.5) * 0.9), y)
    }
  }
  /** broken crystal or rock lying round the foot of a cluster */
  const shards = (x: number, y: number, z: number, r: number) => {
    for (let c = 0; c < (low ? 4 : 11); c++) {
      const a = c * 2.4, d = r * (0.5 + hash(c, x) * 0.7), s = 0.07 + hash(c, z) * 0.13
      m.add(other, hex, at3(x + Math.cos(a) * d, y - 0.04, z + Math.sin(a) * d, s, s * (1 + hash(z, c) * 2), s, hash(c, 2) * 1.8 - 0.9, a, hash(c, 4) * 1.8 - 0.9), y)
    }
  }

  // ---------------------------------------------------------------- arcades: arches on the walls, low enough for the chase camera
  const open = (x: number, z: number) => plan.tile(x, z) === FLOOR
  const arch = (x: number, z: number, a: number, floor: number, broken: boolean, seed: number) => {
    const fx = Math.sin(a), fz = Math.cos(a) // out of the wall, into the room
    const R = 1.65, spring = 2.25, rise = 1.6, N = 8
    const L = (u: number, up: number, out: number) => [x + fz * u + fx * out, floor + up, z - fx * u + fz * out] as const
    const pt = (i: number) => [-R * Math.cos((i / N) * Math.PI), spring + rise * Math.sin((i / N) * Math.PI)] as const
    for (const e of [-1, 1]) {
      const [px, , pz] = L(e * R, 0, 0.14)
      block(wallMat, px, floor, pz, 0.46, spring, 0.42, a, floor)
      block(bandMat, px, floor + spring - 0.24, pz, 0.62, 0.26, 0.54, a, floor, floor)
    }
    for (let i = 0; i < N; i++) {
      if (broken && (i === 3 || i === 4)) continue
      const [u0, y0] = pt(i), [u1, y1] = pt(i + 1), [px, py, pz] = L((u0 + u1) / 2, (y0 + y1) / 2, 0.16)
      const len = Math.hypot(u1 - u0, y1 - y0), roll = Math.atan2(y1 - y0, u1 - u0)
      m.add(wallMat, cube, at3(px, py, pz, len * 1.1, 0.34, 0.46, 0, a, roll), floor)
      // a carved lip under each stone: what the torchlight catches, so the curve reads
      m.add(bandMat, cube, at3(px, py - 0.22, pz, len * 1.06, 0.12, 0.54, 0, a, roll), floor)
    }
    if (site === 2)
      for (let c = 1; c < N; c += low ? 3 : 2) {
        const [u, y] = pt(c), j = hash(c, seed), end = Math.max(1.1, y - 1.2 - j * 1.8)
        limb([L(u * 1.1, y + 1.1, 0.15), L(u + (j - 0.5) * 0.7, (y + end) / 2, 0.85), L(u - (j - 0.5) * 0.5, end, 0.65)], 0.22, 0.025, floor)
      }
  }
  // round halls take the same bays between their piers
  for (const r of plan.rooms) {
    if (!r.round || r.w < 14 || r === plan.wardenRoom || r === plan.riteRoom) continue
    const R = r.w / 2 + 0.7, bays = Math.round((Math.PI * 2 * R) / 5.2)
    for (let k = 0; k < bays; k++) {
      const t = (k / bays) * Math.PI * 2
      if ([-0.2, 0, 0.2].every((e) => plan.tile(r.x + Math.sin(t + e) * (R + 0.6), r.z + Math.cos(t + e) * (R + 0.6)) === SOLID))
        arch(r.x + Math.sin(t) * (R - 0.2), r.z + Math.cos(t) * (R - 0.2), t + Math.PI, r.h, site === 3 && k % 2 === 0, k + r.id * 7)
    }
  }
  for (const r of plan.rooms) {
    if (r.round) continue
    for (const [a, len, depth_] of [[0, r.w, r.d], [Math.PI, r.w, r.d], [Math.PI / 2, r.d, r.w], [-Math.PI / 2, r.d, r.w]] as const) {
      const fx = Math.sin(a), fz = Math.cos(a), bays = Math.floor(len / 4.4)
      for (let k = 0; k < bays; k++) {
        const u = ((k + 0.5) / bays - 0.5) * len
        const x = r.x - (fx * depth_) / 2 + fz * u, z = r.z - (fz * depth_) / 2 - fx * u
        // stone behind both feet and floor before them: never across a door or a drop
        if (![-1.75, 0, 1.75].every((e) => open(x + fz * e + fx * 0.4, z - fx * e + fz * 0.4) && plan.tile(x + fz * e - fx * 0.4, z - fx * e - fz * 0.4) === SOLID)) continue
        arch(x, z, a, r.h, site === 3 && (k + r.id) % 2 === 0, k + r.id * 7)
      }
    }
  }
  // roots over every door of the Root temple
  if (site === 2)
    for (const l of plan.links) {
      const vertical = l.dir === 0
      for (const end of [0, 1]) {
        const x = vertical ? (l.x0 + l.x1) / 2 : end ? l.x1 : l.x0, z = vertical ? (end ? l.z1 : l.z0) : (l.z0 + l.z1) / 2
        const y = plan.floor({ x, z }), out = (end ? 1 : -1) * 0.55
        for (let c = 0, all = low ? 3 : 7; c < all; c++) {
          const j = hash(c + end, l.width + x), u = (c / (all - 1) - 0.5) * l.width
          const px = x + (vertical ? u : 0), pz = z + (vertical ? 0 : u), ox = vertical ? 0 : out, oz = vertical ? out : 0
          // long at the jambs, short over the path
          limb([[px, y + 5.4, pz], [px + ox, y + 4.4, pz + oz], [px + ox + (j - 0.5) * 0.5, y + (Math.abs(u) < l.width * 0.3 ? 3.5 : 1.9) + j * 0.7, pz + oz]], 0.14, 0.02, y)
        }
      }
    }

  // ---------------------------------------------------------------- one great piece on a wall of each room, the temple's own
  const prop = ([x, y, z]: readonly [number, number, number], model: string, h: number, yaw: number) => put(model, x, y, z, yaw, h)
  const relief = (x: number, z: number, a: number, floor: number, s: number) => {
    const fx = Math.sin(a), fz = Math.cos(a) // into the room
    const L = (u: number, up: number, out: number) => [x + fz * u * s + fx * out, floor + up * s, z - fx * u * s + fz * out] as const
    const box = (mat: T.Material, u: number, up: number, out: number, w: number, h: number, d: number) => {
      const [px, py, pz] = L(u, up, out)
      block(mat, px, py, pz, w * s, h * s, d, a, floor, mat === bandMat ? py : floor)
    }
    const piece = (mat: T.Material, g: T.BufferGeometry, u: number, up: number, out: number, sx: number, sy: number, sz = sx, rx = 0, rz = 0) => {
      const [px, py, pz] = L(u, up, out)
      m.add(mat, g, at3(px, py, pz, sx * s, sy * s, sz * s, rx, a, rz), floor)
    }
    const hoop = (mat: T.Material, up: number, out: number, R: number, r: number, rx = 0, ry = 0, arc = Math.PI * 2) => {
      const [px, py, pz] = L(0, up, out)
      ring(mat, px, py, pz, R * s, r, rx, a + ry, 0, arc)
    }
    box(wallMat, 0, -0.1, 0.35, 4.4, 0.45, 0.9)
    if (site === 0) {
      hoop(gold, 3.2, 0.3, 1.7, 0.2)
      hoop(gold, 3.2, 0.3, 0.8, 0.1)
      piece(gold, mound, 0, 3.2, 0.2, 0.55, 0.35, 0.55, Math.PI / 2)
      for (let c = 0; c < 12; c++) {
        const t = (c / 12) * Math.PI * 2
        piece(gold, pin, Math.sin(t) * 1.85, 3.2 + Math.cos(t) * 1.85, 0.3, 0.2, c % 2 ? 0.5 : 1, 0.12, 0, -t)
      }
      for (const e of [-1, 1]) box(wallMat, e * 2.5, -0.1, 0.3, 0.55, 5.6, 0.6)
    } else if (site === 1) {
      box(wallMat, 0, 4.6, 0.3, 2.6, 0.6, 0.8)
      box(bandMat, 0, 5.2, 0.15, 2, 1, 0.3)
      for (const e of [-1, 1]) box(wallMat, e * 1.5, -0.1, 0.25, 0.5, 5.4, 0.55)
      const [px, py, pz] = L(0, 0.3, 0.3)
      sheet(fall!, px, py, pz, 1.7 * s, 4.4 * s, a)
      box(wallMat, 0, 0.2, 0.8, 2.6, 0.55, 0.3)
    } else if (site === 2) {
      for (let c = 0; c < 7; c++) {
        const u = c - 3, j = hash(c, floor)
        limb([L(u * 0.95, -0.2, 0.55 - j * 0.3), L(u * 0.3 + (j - 0.5), 2.2, 0.25), L(u * 0.28 - (j - 0.5), 4.2, 0.3), L(u * 1.05, 6.4 + j, 0.15)], 0.42 - Math.abs(u) * 0.05, 0.08, floor)
      }
      prop(L(0, 0.2, 0.55), 'root-mass', 1.2 * s, a)
    } else if (site === 3) {
      for (const [R, t] of [[1.5, 0.18], [2.4, 0.26]] as const) {
        hoop(R > 2 ? bandMat : wallMat, 2.6, 0.25, R, t, 0, 0, Math.PI)
        for (const e of [-1, 1]) piece(wallMat, pipe, e * R, -0.1, 0.25, t, 2.7)
      }
      for (let c = -2; c <= 2; c++) organPipe(...L(c * 0.44, 0.35, 0.36), 0.18 * s, (3.4 - Math.abs(c) * 0.6) * s, a)
    } else if (site === 4) {
      for (let c = 0; c < 9; c++) {
        const u = (c - 4) / 4, j = hash(c, floor + 11), h = ((1 - Math.abs(u)) * 2.6 + 0.9 + j) * s, r = (0.2 + j * 0.14) * s
        const [px, py, pz] = L(u * 2.1, -0.2, 0.2 + j * 0.3), tilt = (j - 0.4) * 0.35, lean = -u * 0.7
        m.add(other, hex, at3(px, py, pz, r, h, r, tilt, a, lean), floor)
        const up = new T.Vector3(0, h, 0).applyEuler(new T.Euler(tilt, a, lean, 'YXZ'))
        m.add(other, tip, at3(px + up.x, py + up.y, pz + up.z, r * 0.92, r * 2, r * 0.92, tilt, a, lean), floor)
      }
      const [px, , pz] = L(0, 0, 0.6)
      shards(px, floor, pz, 2 * s)
    } else if (site === 5) {
      // nearly flat to the wall: tipped far out they crossed the camera
      hoop(aged!, 3.4, 0.45, 1.7, 0.17)
      hoop(bronze, 3.4, 0.5, 1.25, 0.09, 0.14)
      hoop(aged!, 3.4, 0.55, 0.85, 0.08, 0.05, 0.16)
      piece(other, star, 0, 3.4, 0.45, 0.34, 0.34)
      for (const e of [-1, 1]) piece(wallMat, five, e * 2.3, -0.1, 0.35, 0.5, 4.6, 0.4)
    } else if (site === 6) {
      for (let c = -4; c <= 4; c++) piece(other, hex, c * 0.5, -0.1, c & 1 ? 0.15 : 0.45, 0.3, 1.2 + (4 - Math.abs(c)) * 0.8 + hash(c, floor))
      const [px, py, pz] = L(0, 0.2, 0.85)
      sheet(fall!, px, py, pz, 0.9 * s, 4.6 * s, a)
    } else {
      prop(L(0, 0, 0.25), 'inv-gate', 5 * s, a)
      for (const e of [-1, 1]) {
        box(wallMat, e * 2.6, -0.1, 0.3, 0.6, 5.4, 0.6)
        const [px, , pz] = L(e * 1.9, 0, 0.7)
        chain(px, pz, floor + 6.5 * s, floor + 2 * s, floor)
      }
    }
  }
  for (const r of plan.rooms) {
    if (r === plan.wardenRoom || r === plan.riteRoom || r.kind === 'gauntlet' || r.kind === 'entry') continue // the first room hangs banners: a great relief on its side wall crossed the camera
    const side = r.kind === 'vault' || r.kind === 'shrine' || r.kind === 'secret' || r.kind === 'font'
    const s = side ? 0.8 : 1.15
    const ahead = [Math.PI, Math.PI / 2, -Math.PI / 2][r.dir]
    // ahead if that wall is whole, else a side
    for (const a of [ahead, ahead + Math.PI / 2, ahead - Math.PI / 2]) {
      const fx = Math.sin(a), fz = Math.cos(a), d = r.round ? r.w / 2 + 0.35 : (Math.abs(fx) > 0.5 ? r.w : r.d) / 2
      const whole = [-2.2, 0, 2.2].every((u) => {
        const x = r.x + fx * d + fz * u * s, z = r.z + fz * d - fx * u * s
        return plan.tile(x + fx * 1.1, z + fz * 1.1) === SOLID && (r.round || open(x - fx * 0.6, z - fz * 0.6))
      })
      if (!whole) continue
      relief(r.x + fx * d, r.z + fz * d, a + Math.PI, r.h, s)
      break
    }
    // what the detour is worth: banks of gold in the hidden hoard
    if (r.kind === 'secret') for (const e of [-1, 1]) heap(r.x + e * 2.4, r.h, r.z - 1.2 + e * 0.8, 0.85)
    // the great rooms are not empty drums: something overhead, something fallen
    if (r.kind === 'arena' || r === plan.sealRoom) {
      hang(r.x, r.z, r.h, 2.2, r.id)
      const R = Math.min(r.w, r.d) / 2
      for (let c = 0; c < 6; c++) {
        const t = c * 1.047 + 0.3, x = r.x + Math.sin(t) * (R - 1.6), z = r.z + Math.cos(t) * (R - 1.6)
        if (!open(x, z) || Math.abs(plan.floor({ x, z }) - r.h) > 0.05) continue
        // a fallen column in two drums, and a chain that once held a lamp
        for (let q = 0; q < 2; q++) m.add(wallMat, pipe, at3(x + Math.cos(t) * q * 0.9, r.h + 0.3, z - Math.sin(t) * q * 0.9, 0.42 - q * 0.06, 0.75, 0.42 - q * 0.06, Math.PI / 2, t + Math.PI / 2 + q * 0.5), r.h)
        const px = r.x + Math.sin(t + 0.5) * R * 0.6, pz = r.z + Math.cos(t + 0.5) * R * 0.6, end = r.h + 4.6 + hash(c, r.id)
        chain(px, pz, r.h + 10, end, r.h)
        ring(bronze, px, end - 0.1, pz, 0.3, 0.06)
      }
    }
  }

  // ---------------------------------------------------------------- the first room: the temple says whose it is
  {
    const r = plan.rooms[0], way = plan.links.find((l) => l.a === 0 || l.b === 0)!
    const door = (way.x0 + way.x1) / 2, wall = r.z - r.d / 2, y = r.h
    const hue = [0xa8380e, 0x0c6e68, 0x3c6e12, 0x14508e, 0x96204e, 0x222e90, 0xa02408, 0x8e0c10][site]
    const cloth = std(hue, 0.85, 0.02, new T.Color(hue).multiplyScalar(0.3).getHex()) // lit a little from within, so cold halls keep their colour
    const flag = own(new T.ShapeGeometry(new T.Shape([[-0.75, 0], [-0.75, -3.3], [0, -2.7], [0.75, -3.3], [0.75, 0]].map(([x, h]) => new T.Vector2(x, h)))))
    /** a banner flat on a wall: rod, cloth, two gilt bars and the temple's sun */
    const banner = (x: number, z: number, yaw: number) => {
      const fx = Math.sin(yaw), fz = Math.cos(yaw), top = y + 5.2
      const out = (d: number) => [x + fx * d, z + fz * d] as const
      const [cx, cz] = out(0.12), [bx, bz] = out(0.15)
      m.add(cloth, flag, at3(cx, top, cz, 1, 1, 1, 0, yaw), y)
      block(bronze, out(0.16)[0], top, out(0.16)[1], 1.9, 0.14, 0.14, yaw, y)
      for (const h of [0.35, 2.55]) block(gold, bx, top - h, bz, 1.5, 0.09, 0.03, yaw, y)
      const [dx, dz] = out(0.18)
      ring(gold, dx, top - 1.45, dz, 0.46, 0.055, 0, yaw)
      m.add(gold, mound, at3(dx, top - 1.45, dz, 0.24, 0.1, 0.24, Math.PI / 2, yaw), y)
      for (let c = 0; c < 8; c++) {
        const t = (c / 8) * Math.PI * 2, u = Math.cos(t) * 0.55
        m.add(gold, pin, at3(dx + fz * u, top - 1.45 + Math.sin(t) * 0.55, dz - fx * u, 0.1, 0.22, 0.04, 0, yaw, t - Math.PI / 2), y)
      }
    }
    for (const s of [-1, 1]) {
      banner(door + s * 4.35, wall, 0)
      for (const deep of [-4.2, -0.4]) banner(r.x - s * (r.w / 2), r.z + deep, (s * Math.PI) / 2)
    }
    // the great seal over the way on
    const sun = y + 5.35
    carve('SunRelief', door, sun - 0.9, wall + 0.15, 1.9, 0)
    ring(gold, door, sun, wall + 0.3, 1.15, 0.1, 0, 0)
    // what was left along the walls, between the fires
    const goods = site === 7 ? ['inv-barrel', 'inv-crate', 'inv-crate-long'] : ['offering-gold-vase', 'pot-lidded', 'offering-copper-urn']
    for (const s of [-1, 1])
      goods.forEach((g, i) => put(g, r.x + s * (r.w / 2 - 0.65), y, r.z - 0.5 + (i - 1) * 0.75, i * 2.1 + s, i === 1 ? 1 : 0.7))
  }

  // ---------------------------------------------------------------- halls: the middle is not bare
  for (const r of plan.rooms) {
    if (r.kind !== 'hall') continue
    if (site !== 5) disc({ x: r.x, z: r.z }, 2.3) // the Star temple's compass already marks the middle
    if (r !== plan.sealRoom) hang(r.x, r.z, r.h, 1.5, r.id)
  }

  // ---------------------------------------------------------------- the warden's hall
  const w = plan.wardenRoom, floor = w.h, top = floor + WALL
  const around = (deg: number, radius: number) => {
    const a = (deg * Math.PI) / 180 + [Math.PI, Math.PI / 2, -Math.PI / 2][w.dir]
    return [w.x + Math.sin(a) * radius, w.z + Math.cos(a) * radius] as const
  }

  plan.stations.forEach((st, i) => {
    const fx = Math.sin(st.yaw), fz = Math.cos(st.yaw), y = floor, k = st.yaw
    /** across the station, up, and toward the middle of the room */
    const L = (across: number, up: number, to = 0) => [st.x + fz * across + fx * to, y + up, st.z - fx * across + fz * to] as const
    const box = (mat: T.Material, across: number, up: number, to: number, sx: number, sy: number, sz: number, v0 = y) => {
      const [px, py, pz] = L(across, up, to)
      block(mat, px, py, pz, sx, sy, sz, st.yaw, y, v0 === y ? y : py)
    }
    const shape = (mat: T.Material, g: T.BufferGeometry, across: number, up: number, to: number, sx: number, sy: number, sz = sx, rx = 0, rz = 0, turn = 0) => {
      const [px, py, pz] = L(across, up, to)
      m.add(mat, g, at3(px, py, pz, sx, sy, sz, rx, st.yaw + turn, rz), y)
    }
    const prop = (model: string, across: number, up: number, to: number, h: number, turn = 0) => {
      const [px, py, pz] = L(across, up, to)
      put(model, px, py, pz, st.yaw + turn, h)
    }

    if (st.main) {
      // the dais under the great idol
      for (let t = 0; t < 3; t++) box(wallMat, 0, t * 0.22 - 0.1, -0.5, 6.6 - t * 1.1, 0.32, 3.6 - t * 0.5)
      // the plan stands the idol at 2.2 m: a plinth carries it from the dais
      box(wallMat, 0, 0.6, 0, 2.3, 1.45, 1.9)
      box(bandMat, 0, 2.02, 0, 2.7, 0.2, 2.2, -1)
      const [bx, , bz] = L(0, 0, -1.5)
      if (site === 0) {
        // the dawn: a great gilt sun rising behind the altar
        const sy = y + 5.9
        ring(gold, bx, sy, bz, 1.9, 0.26, 0, st.yaw)
        ring(gold, bx, sy, bz, 1.25, 0.09, 0, st.yaw)
        for (let a = 0; a < 16; a++) {
          const t = (a / 16) * Math.PI * 2, len = a % 2 ? 0.7 : 1.25, [px, , pz] = L(Math.cos(t) * 2.1, 0, -1.5)
          m.add(gold, pin, at3(px, sy + Math.sin(t) * 2.1, pz, 0.24, len, 0.08, 0, st.yaw, t - Math.PI / 2), y)
        }
        for (const s of [-1, 1]) {
          shape(wallMat, square, s * 5.6, 0, -0.9, 0.95, 7.4)
          shape(gold, pin, s * 5.6, 7.4, -0.9, 0.55, 0.9)
        }
      } else if (site === 1 || site === 6) {
        // two broad falls either side of the altar, into glowing or running troughs
        for (const s of [-1, 1]) {
          const [px, , pz] = L(s * 5.2, 0, -1.6)
          sheet(fall!, px, y + 0.3, pz, 2.6, WALL - 0.3, st.yaw)
          box(wallMat, s * 5.2, 6.9, -1.9, 3.4, 0.7, 1.1)
          box(bandMat, s * 5.2, 7.6, -1.9, 3, 0.9, 0.9, -1)
          for (const e of [-1, 1]) box(wallMat, s * 5.2 + e * 1.65, -0.2, -1.7, 0.55, 7.2, 0.9)
          box(wallMat, s * 5.2, -0.1, -0.5, 3.8, 0.55, 0.35)
          box(site === 6 ? gold : wallMat, s * 5.2, 0.02, -1.1, 3.2, 0.14, 1.1)
          if (site === 6) flame(px + fx * 0.8, y + 0.7, pz + fz * 0.8, 1.6)
        }
        if (site === 6) for (let c = -5; c <= 5; c++) shape(other, hex, c * 0.55, -0.1, -1.7 - (c & 1) * 0.35, 0.34, 2.6 + (5 - Math.abs(c)) * 0.75 + hash(c, 3))
      } else if (site === 2) {
        // one vast tree has taken the far wall
        for (let c = 0; c < 9; c++) {
          const a = (c - 4) * 1.15, j = hash(c, 7)
          limb([L(a * 1.15, -0.2, -0.3 - j), L(a * 0.42 + (j - 0.5), 2.6, -1.6), L(a * 0.3 - (j - 0.5) * 1.4, 5.4, -1.3), L(a * 1.3, WALL + 0.2, -0.8 + j * 2)], 0.62 - Math.abs(a) * 0.05, 0.22, y)
        }
        for (const s of [-1, 1]) {
          prop('root-mass', s * 3.2, -0.1, -0.2, 1.7, s)
          flame(...L(s * 2.6, 1, 1.1), 1.3)
        }
      } else if (site === 3) {
        // a flooded apse: arches one within another over still water
        for (const [R, t] of [[3.1, 0.26], [4.5, 0.34], [5.9, 0.42]] as const) {
          const back = -1.2 - R * 0.14
          const [px, , pz] = L(0, 0, back)
          ring(R === 4.5 ? bandMat : wallMat, px, y + 2.1, pz, R, t, 0, st.yaw, 0, Math.PI)
          for (const s of [-1, 1]) shape(wallMat, pipe, s * R, -0.1, back, t * 1.25, 2.3)
        }
        const [px, , pz] = L(0, 0, 0.1)
        pool(px, y + 0.7, pz, 2.1)
      } else if (site === 4) {
        // a crown of salt grown out of the far wall
        for (let c = 0; c < 15; c++) {
          const a = (c - 7) / 7, j = hash(c, 11), h = (1 - Math.abs(a)) * 5 + 2 + j * 1.6
          shape(other, hex, a * 4.6, -0.3, -1.4 - j * 0.6, 0.26 + j * 0.14, h * 0.62, 0.26 + j * 0.14, (j - 0.6) * 0.3, -a * 0.75)
          const lean = -a * 0.75, tilt = (j - 0.6) * 0.3
          const [px, py, pz] = L(a * 4.6, -0.3, -1.4 - j * 0.6)
          const up = new T.Vector3(0, h * 0.62, 0).applyEuler(new T.Euler(tilt, st.yaw, lean, 'YXZ'))
          m.add(other, tip, at3(px + up.x, py + up.y, pz + up.z, (0.26 + j * 0.14) * 0.92, 0.8, (0.26 + j * 0.14) * 0.92, tilt, st.yaw, lean), y)
          if (c % 4 === 1) shards(px, y, pz, 1)
        }
      } else if (site === 5) {
        // the star dial: an armillary as tall as the hall
        const cy = y + 4.7
        ring(gold, bx, cy, bz, 3.4, 0.17, 0, st.yaw)
        ring(bronze, bx, cy, bz, 3.0, 0.11, Math.PI / 2.4, st.yaw)
        ring(gold, bx, cy, bz, 2.6, 0.09, 0.45, st.yaw + 1.0)
        ring(bronze, bx, cy, bz, 2.2, 0.08, -0.6, st.yaw - 0.7)
        m.add(other, star, at3(bx, cy, bz, 0.7), y)
        for (const s of [-1, 1]) shape(wallMat, square, s * 4.1, -0.1, -1.5, 0.8, 4.9)
      } else {
        // the vault: the stolen things behind iron
        for (const c of low ? [0] : [-1, 0, 1]) prop('inv-gate', c * 5, -0.05, c ? -1.3 : -1.7, c ? 5.2 : 7)
        for (const s of [-1, 1]) {
          const [hx, hy, hz] = L(s * 2.9, 0, 0.1)
          heap(hx, hy, hz, 1.15)
          if (!low) prop('loot-candelabra', s * 2.9, 0.5, 0.1, 1.5)
        }
      }
      return
    }

    const pair = i >> 1, side = i & 1 ? 1 : -1
    if (site === 0) {
      // a ring of obelisks that falls in height toward the door
      const h = [7, 6.1, 5.2, 4.4][pair]
      box(wallMat, 0, -0.1, 0, 1.9, 0.6, 1.9)
      box(bandMat, 0, 0.5, 0, 1.5, 0.45, 1.5, -1)
      shape(wallMat, square, 0, 0.9, 0, 0.8, h)
      shape(gold, pin, 0, 0.9 + h, 0, 0.47, 0.85)
      for (let c = 1; c < h - 1; c += 1.5) box(gold, 0, 0.9 + c, 0, 1.2 - c * 0.07, 0.1, 1.2 - c * 0.07)
      if (pair % 2 === 0) flame(...L(0, 1.4, 0.95), 0.9)
    } else if (site === 1) {
      if (pair % 2 === 0) {
        // a spout pouring into its basin
        box(wallMat, 0, -0.1, -1, 2.3, 7.3, 0.6)
        box(wallMat, 0, 7.2, -0.9, 2.7, 0.45, 0.9)
        box(bandMat, 0, 5.3, -0.62, 1.7, 1.5, 0.3, -1)
        box(wallMat, 0, 4.9, -0.25, 0.9, 0.45, 1.1)
        for (const s of [-1, 1]) {
          box(bronze, s * 1.35, -0.1, 0.5, 0.3, 1.3, 0.3)
          flame(...L(s * 1.35, 1.5, 0.5), 0.75)
        }
        const [px, , pz] = L(0, 0, 0.3)
        sheet(fall!, px, y + 0.55, pz, 0.85, 4.4, st.yaw)
        pool(px, y + 0.56, pz, 0.95)
        shape(wallMat, pipe, 0, -0.1, 0.3, 1.1, 0.65)
      } else {
        // a stilled drum column, greened
        box(wallMat, 0, -0.1, 0, 1.8, 0.5, 1.8)
        for (let c = 0; c < 4 - (pair >> 1); c++) shape(wallMat, pipe, (hash(c, i) - 0.5) * 0.2, 0.4 + c * 1.25, 0, 0.75, 1.15, 0.75, 0, 0, c)
        for (let c = 0; c < 3 - (pair >> 1); c++) ring(bronze, st.x, y + 1.6 + c * 1.25, st.z, 0.78, 0.09)
      }
    } else if (site === 2) {
      // buttress roots that come down from the ceiling
      for (let c = 0; c < 3; c++) {
        const j = hash(c, i)
        limb([L((c - 1) * 0.9, -0.2, 0.7 - j), L((c - 1) * 0.35, 1.8 + j, -0.3), L((1 - c) * 0.6, 4.6 + j * 2, -1), L((c - 1) * 1.6 + side, WALL + 0.3, j * 3 - 1)], 0.5 - c * 0.05, 0.2, y)
      }
      prop(pair % 2 ? 'wood-stump' : 'root-mass', 0, -0.1, 0.1, pair % 2 ? 1.3 : 1.1, i * 1.3)
      flame(...L(side * 0.9, 1.5, 0.9), 0.85)
    } else if (site === 3) {
      if (pair % 2 === 0) {
        // organ pipes of the choir
        for (let c = -2; c <= 2; c++) organPipe(...L(c * 0.54, 0.85, -Math.abs(c) * 0.12), 0.23 - Math.abs(c) * 0.02, 5.6 - Math.abs(c) * 1.45 - pair * 0.3, st.yaw)
        box(bandMat, 0, -0.1, 0.1, 3, 0.55, 1.1, -1)
        box(wallMat, 0, 0.45, -0.1, 2.9, 0.4, 0.8) // the wind chest they stand on
        flame(...L(0, 7.1 - pair * 0.3, 0), 1.2)
        for (const s of [-1, 1]) flame(...L(s * 1.25, 0.9, 0.55), 0.9)
      } else {
        // a singer raised on a column
        box(wallMat, 0, -0.1, 0, 1.7, 0.5, 1.7)
        shape(wallMat, pipe, 0, 0.4, 0, 0.55, 3.6 - pair * 0.2)
        box(bandMat, 0, 4 - pair * 0.2, 0, 1.5, 0.3, 1.5, -1)
        carve('WatchStone', st.x, y + 4.3 - pair * 0.2, st.z, 1.8, st.yaw, true)
        for (const s of [-1, 1]) flame(...L(s * 0.62, 4.6 - pair * 0.2, 0.62), 0.8)
      }
    } else if (site === 4) {
      if (pair % 2 === 0) {
        // an archive stack: jars and tablets shelf on shelf
        box(wallMat, 0, -0.1, -0.55, 2.9, 6.1, 0.25)
        for (const s of [-1, 1]) box(wallMat, s * 1.4, -0.1, -0.1, 0.35, 6.3, 0.9)
        for (let c = 0; c < 5; c++) {
          box(c === 4 ? bandMat : wallMat, 0, c * 1.3 + 0.35, -0.1, 3.2, c === 4 ? 0.55 : 0.16, 1, c === 4 ? -1 : y)
          if (c === 4) break
          for (let q = -1; q <= 1; q++) {
            const j = hash(c * 3 + q, i)
            if (low || j < 0.35) box(bandMat, q * 0.75, c * 1.3 + 0.51, -0.15, 0.5, 0.45 + j, 0.14, -1)
            else prop(j < 0.7 ? 'pot-lidded' : 'pot-clay', q * 0.75, c * 1.3 + 0.51, -0.1, j < 0.7 ? 0.42 : 0.6, j * 9)
          }
        }
      } else {
        for (let c = 0; c < 6; c++) {
          const j = hash(c, i), h = c ? 0.5 + j * 1.3 : 2.9 - pair * 0.3, r = c ? 0.13 + j * 0.1 : 0.3
          const a = c * 1.26, rx = c ? Math.sin(a) * 0.4 : 0, rz = c ? Math.cos(a) * 0.4 : 0.05
          const [px, py, pz] = L(c ? Math.cos(a) * -0.5 : 0, -0.2, c ? Math.sin(a) * 0.5 : 0)
          m.add(other, hex, at3(px, py, pz, r, h, r, rx, st.yaw, rz), y)
          const up = new T.Vector3(0, h, 0).applyEuler(new T.Euler(rx, st.yaw, rz, 'YXZ'))
          m.add(other, tip, at3(px + up.x, py + up.y, pz + up.z, r * 0.92, r * 2.4, r * 0.92, rx, st.yaw, rz), y)
        }
        shards(st.x, y, st.z, 1.1)
      }
    } else if (site === 5) {
      // standing stones, each under its own star
      const h = [6.4, 5.2, 6, 4.6][pair]
      box(wallMat, 0, -0.1, 0, 2, 0.45, 1.6)
      shape(wallMat, five, 0, 0.3, 0, 0.95, h, 0.55)
      ring(gold, st.x, y + h * 0.62, st.z, 0.85, 0.06, Math.PI / 2 + side * 0.25, st.yaw)
      shape(other, star, 0, h + 1, 0, 0.28, 0.45)
    } else if (site === 6) {
      // organ basalt, tallest at the back
      for (let c = 0; c < 9; c++) {
        const col = (c % 3) - 1, row = Math.floor(c / 3), j = hash(c, i)
        shape(other, hex, col * 0.66 + (row & 1) * 0.3 - 0.15, -0.2, row * -0.55 + 0.45, 0.37, Math.max(0.5, (row + 0.3) * (1.9 - pair * 0.18) + j * 1.3))
      }
      if (pair % 2 === 0) {
        const [px, , pz] = L(0, 0, -1.5)
        sheet(fall!, px, y, pz, 1.5, WALL, st.yaw)
        box(wallMat, 0, 6.7, -1.6, 2.3, 0.6, 0.9)
        flame(...L(1.15, 0.7, 0.5), 0.8)
      }
    } else if (pair % 2 === 0 && !(low && pair)) {
      // a gun on its bed, laid on the middle of the room
      box(wallMat, 0, -0.1, 0, 2.3, 0.45, 2.3)
      prop('inv-cannon', 0, 0.35, 0, 1.15)
      prop('inv-barrel', -1.05 * side, 0.35, -0.6, 0.9)
    } else {
      // heaped plunder
      box(wallMat, 0, -0.1, 0, 2.4, 0.35, 2)
      const [hx, hy, hz] = L(-0.4 * side, 0.25, -0.2)
      heap(hx, hy, hz, 0.8)
      prop('loot-chest', 0.45 * side, 0.25, 0.2, 1, 0.4 * side)
      if (!low) {
        prop('loot-goblets', -0.3 * side, 0.25, 0.65, 0.45)
        prop('loot-candelabra', -0.4 * side, 0.95, -0.2, 1.3)
      }
      prop('inv-crate', 0.3 * side, 0.25, -0.6, 0.7, 0.9)
    }
    void k
  })

  // ---------------------------------------------------------------- over the warden's floor
  if (rain) {
    ring(wallMat, w.x, floor + 7.5, w.z, 4.2, 0.38)
    for (let a = 0; a < 6; a++) {
      const t = a * 1.047 + 0.5
      sheet(rain, w.x + Math.sin(t) * 4.2, floor, w.z + Math.cos(t) * 4.2, 1.5, 7.4, t)
    }
  }
  // great beams from the eye of the dome out to the wall
  ring(site === 0 || site === 5 ? gold : site === 7 ? iron : wallMat, w.x, top - 0.25, w.z, 3.4, 0.22)
  if (site !== 2)
    for (let a = 0; a < 8; a++) {
      const t = (a / 8) * Math.PI * 2 + 0.39
      block(wallMat, w.x + Math.sin(t) * 10.4, top - 0.55, w.z + Math.cos(t) * 10.4, 0.7, 0.65, 13.8, t, floor)
    }
  else
    for (let a = 0; a < 5; a++) {
      const t = a * 1.26
      limb([[w.x + Math.sin(t) * 17, top - 2, w.z + Math.cos(t) * 17], [w.x + Math.sin(t + 0.6) * 7, top - 0.3, w.z + Math.cos(t + 0.6) * 7], [w.x + Math.sin(t + 2.4) * 7, top - 0.6, w.z + Math.cos(t + 2.4) * 7], [w.x + Math.sin(t + 3) * 17, top - 2.4, w.z + Math.cos(t + 3) * 17]], 0.5, 0.3, floor)
    }
  for (const [deg, radius] of [[-24, 11], [24, 11], [-58, 12.5], [58, 12.5], [-118, 11], [118, 11]] as const) {
    const [px, pz] = around(deg, radius)
    hang(px, pz, floor, 1.2, deg)
  }
  // the middle of the Star and Ash halls belongs to the fight: it is drawn into the floor, never stood on it
  if ((site === 5 || site === 6) && other) {
    // inlay, never a signal: tarnished bronze under the stars, dead ash in the fire temple
    const lines = site === 5 ? std(0x453a24, 0.6, 0.6) : std(0x4e433c, 0.75, 0.35)
    const points = new T.Shape()
    for (let i = 0; i < 10; i++) points[i ? 'lineTo' : 'moveTo'](Math.sin((i * Math.PI) / 5) * (i % 2 ? 0.4 : 1), Math.cos((i * Math.PI) / 5) * (i % 2 ? 0.4 : 1))
    const flat = own(new T.ShapeGeometry(points).rotateX(-Math.PI / 2)), inlaid = std(0x75653e, 0.45, 0.6, 0x0a0805)
    for (const r of plan.rooms) {
      if (r === plan.wardenRoom || r === plan.riteRoom || Math.min(r.w, r.d) < 10) continue
      if (site === 5 && hash(r.id, 3) < 0.45) continue // not every floor is a chart
      const R = Math.min(r.w, r.d) * 0.28
      /** a thin strip from a to b, only where it lies on the room's own level */
      const strip = (mat: T.Material, a0: number, r0: number, a1: number, r1: number, wide: number) => {
        const x0 = r.x + Math.sin(a0) * r0, z0 = r.z + Math.cos(a0) * r0, x1 = r.x + Math.sin(a1) * r1, z1 = r.z + Math.cos(a1) * r1
        if ([[x0, z0], [x1, z1]].some(([x, z]) => plan.tile(x, z) !== FLOOR || Math.abs(plan.floor({ x, z }) - r.h) > 0.05)) return
        const len = Math.hypot(x1 - x0, z1 - z0)
        m.add(mat, square, at3((x0 + x1) / 2, r.h - 0.028, (z0 + z1) / 2, wide, 0.04, len, 0, Math.atan2(x1 - x0, z1 - z0)), r.h)
      }
      const ring = (radius: number, n: number, wide: number, gap = 0) => {
        for (let i = 0; i < n; i++) {
          if (gap && hash(i, r.id + radius) < gap) continue
          strip(lines, (i / n) * Math.PI * 2, radius, ((i + 1.04) / n) * Math.PI * 2, radius, wide)
        }
      }
      if (site === 5) {
        // a compass of eight ways, a star at each end; no circles, a ring under the feet reads as a telegraph
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2, long = i % 2 ? R * 0.78 : R * 1.25
          strip(lines, a, R * 0.2, a, long, 0.06)
          const x = r.x + Math.sin(a) * long, z = r.z + Math.cos(a) * long
          if (plan.tile(x, z) === FLOOR && Math.abs(plan.floor({ x, z }) - r.h) < 0.05) m.add(inlaid, flat, at3(x, r.h + 0.016, z, 0.3, 1, 0.3, 0, a), r.h)
        }
      } else {
        // the floor has cracked in a wheel and the fire shows through
        ring(R, 44, 0.06, 0.45)
        for (let i = 0; i < 7; i++) {
          let a = (i / 7) * Math.PI * 2 + hash(i, r.id), at0 = R * 0.2
          for (let k = 0; k < 7; k++) {
            const b = a + (hash(i * 7 + k, r.id) - 0.5) * 1.1, at1 = at0 + R * 0.17
            strip(lines, a, at0, b, at1, 0.085 - k * 0.01)
            a = b
            at0 = at1
          }
        }
      }
    }
  }
  if (site === 5 && other) {
    // a night sky under the roof
    for (let c = 0; c < 240; c++) {
      const a = c * 2.4, r = Math.sqrt(c / 240) * 16
      m.add(other, star, at3(w.x + Math.cos(a) * r, top - 0.1 - hash(c, 5) * 0.5, w.z + Math.sin(a) * r, 0.035 + hash(c, 9) ** 4 * 0.16), floor)
    }
  }
}

export type StageInput = {
  dungeon: Dungeon
  depth: DepthAssets
  kit: T.Object3D // the 0.27 carved pieces (models.sovereign)
  theme: DepthTheme
  mural: { map: T.Texture; normalMap: T.Texture }
  low: boolean
}

export function buildStage({ dungeon, depth, kit, theme, mural, low }: StageInput) {
  const plan = dungeon.plan, site = dungeon.site
  const group = new T.Group()
  group.name = 'temple-stage'
  const owned: { dispose(): void }[] = []
  const own = <V extends { dispose(): void }>(v: V) => (owned.push(v), v)
  for (const parts of [...Object.values(depth.props), ...Object.values(depth.stones).flat()])
    for (const p of parts) if (p.material instanceof T.MeshStandardMaterial) fieldLit(p.material)

  // ---------------------------------------------------------------- stone
  const over = depth.surfaces[theme.over]
  const look = { low, over, overTint: theme.overTint, lava: theme.lava, glow: theme.glow * (theme.lava ? 0.55 : 1) } // lava cracks stay under the telegraphs
  const floorMat = own(stone(depth.floor, { ...look, scale: theme.scale[1], tint: theme.floorTint, overlay: theme.overlay, wet: theme.wet }))
  const wallMat = own(stone(depth.wall, { ...look, scale: theme.scale[0], tint: theme.wallTint, overlay: theme.overlay, wet: theme.wet * 0.7, cut: true, relief: 0.05 }))
  const ceilMat = own(stone(depth.wall, { ...look, scale: theme.scale[0] * 1.3, tint: new T.Color(theme.wallTint).multiplyScalar(0.55).getHex(), overlay: theme.overlay * 0.5 }))
  // the carved course: one row of the 4 x 4 glyph sheet is 0.9 m tall
  const gilt = new T.Color(theme.wallTint).lerp(new T.Color(theme.accent), 0.3).multiplyScalar(1.25)
  const bandMat = own(stone(depth.surfaces[theme.band], { low, scale: 3.6, tint: gilt.getHex(), overlay: theme.overlay * 0.25, overTint: theme.overTint, wet: theme.wet * 0.3, metal: 0.22, bump: 1.7, cut: true }))
  const sealSet = depth.surfaces['sun-seal-disc']
  const sealMat = own(stone(sealSet, { low, scale: 1, tint: 0xa08c70, bump: 1.6, metal: 0.2, wet: theme.wet * 0.3 }))
  sealMat.polygonOffset = true
  sealMat.polygonOffsetFactor = -2
  const rockMat = own(stone(depth.wall, { ...look, scale: theme.scale[0] * 1.6, tint: new T.Color(theme.wallTint).multiplyScalar(0.3).getHex(), overlay: 0 }))
  const bronze = own(fieldLit(new T.MeshStandardMaterial({ color: 0xa4743a, roughness: 0.45, metalness: 0.7 })))
  const gold = own(fieldLit(new T.MeshStandardMaterial({ color: 0xd8a84a, roughness: 0.4, metalness: 0.65, emissive: 0x241604 })))

  const m = new Mesher()
  m.whole.add(bronze).add(gold).add(rockMat)
  floors(m, floorMat, ceilMat, plan)
  bedrock(m, rockMat, plan)
  const floorAt = (x: number, z: number) => plan.floor({ x, z })
  const rows = profile(low), cols = low ? 1 : 2
  const walls = edges(plan, (t) => t !== SOLID, (t) => t === SOLID)
  const corner = corners(walls)
  const circle = rounding(plan)
  for (const e of walls) {
    const room = circle.of(e.cell), round = room && ((x: number, z: number) => circle.snap(room, x, z))
    if (plan.grid[e.cell] === PIT) {
      wallSheet(m, wallMat, e, [[-13, 0, 1], [-6, 0, 1.6], ...rows.lower, ...rows.upper], corner, floorAt, cols, undefined, round)
      continue
    }
    wallSheet(m, wallMat, e, rows.lower, corner, floorAt, cols, undefined, round)
    wallSheet(m, wallMat, e, rows.upper, corner, floorAt, cols, undefined, round)
    const row = Math.floor(hash(e.nx ? e.x : e.z, e.nx * 2 + e.nz) * 4)
    wallSheet(m, bandMat, e, [[2.66, 0.1, 0], [3.6, 0.1, 0]], corner, floorAt, 1, (h) => row * 0.9 + ((h - 2.66) / 0.94) * 0.9, round)
  }
  // cliffs: from the lip of every bridge and ledge down into the drop
  const cliffs = edges(plan, (t) => t === PIT, (t) => t === FLOOR || t === GATE)
  const cliffCorner = corners(cliffs)
  for (const e of cliffs)
    wallSheet(m, wallMat, e, [[-13, 0, 1], [-7, 0, 2], [-3.4, 0, 1.6], [-1.3, 0, 1.2], [-0.42, 0, 0.3], [-0.4, 0.17, 0], [0, 0.17, 0], [0.005, -0.02, 0]], cliffCorner, floorAt, cols)

  const box = own(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0))
  const drum = own(new T.CylinderGeometry(0.5, 0.56, 1, 8).translate(0, 0.5, 0))
  const block = (mat: T.Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, base = floorAt(x, z), v0 = base) =>
    m.add(mat, box, new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw), new T.Vector3(w, h, d)), base, v0)

  // corridor mouths: piers, corbels and a carved lintel, so each reads as a doorway into a vault
  for (const l of plan.links) {
    const vertical = l.dir === 0
    const ends: Point[] = vertical ? [{ x: (l.x0 + l.x1) / 2, z: l.z0 }, { x: (l.x0 + l.x1) / 2, z: l.z1 }] : [{ x: l.x0, z: (l.z0 + l.z1) / 2 }, { x: l.x1, z: (l.z0 + l.z1) / 2 }]
    for (const p of ends) {
      const yaw = vertical ? 0 : Math.PI / 2, ax = vertical ? 1 : 0, az = vertical ? 0 : 1, y = floorAt(p.x, p.z), half = l.width / 2
      for (const s of [-1, 1]) {
        const q = (o: number) => [p.x + ax * s * o, p.z + az * s * o] as const
        const [jx, jz] = q(half + 0.12)
        block(wallMat, jx, y - 0.4, jz, 0.62, 5, 0.95, yaw, y)
        block(wallMat, jx, y, jz, 0.8, 0.5, 1.1, yaw, y)
        block(bandMat, jx, y + 2.66, jz, 0.7, 0.9, 1.04, yaw, y, y + 2.66)
        const [c1, d1] = q(half - 0.3), [c2, d2] = q(half - 0.85)
        block(wallMat, c1, y + 3.95, d1, 0.6, 0.65, 0.9, yaw, y)
        if (l.width > 3) block(wallMat, c2, y + 4.25, d2, 0.55, 0.35, 0.86, yaw, y)
      }
      block(wallMat, p.x, y + 4.6, p.z, l.width + 1.5, 0.3, 1.15, yaw, y)
      block(bandMat, p.x, y + 4.9, p.z, l.width + 1.3, 0.9, 1, yaw, y, y + 4.9)
      block(wallMat, p.x, y + 5.8, p.z, l.width + 1.7, 0.34, 1.2, yaw, y)
      block(wallMat, p.x, y + 6.1, p.z, l.width + 0.6, 2.4, 0.7, yaw, y)
    }
  }
  // round rooms: floor and ceiling out to the true wall, then piers that make it masonry
  for (const r of plan.rooms) {
    if (!r.round) continue
    const R = r.w / 2 + 0.7
    const at0 = (k: number, rad: number, y: number) => [r.x + Math.sin((k / 72) * Math.PI * 2) * rad, y, r.z + Math.cos((k / 72) * Math.PI * 2) * rad] as const
    for (let a = 0; a < 72; a++) {
      const [mx, , mz] = at0(a + 0.5, R - 0.6, 0)
      if (circle.doorway(mx, mz) < 1) continue
      quad(m, floorMat, [at0(a, R - 1.5, r.h - 0.006), at0(a, R + 0.2, r.h - 0.006), at0(a + 1, R + 0.2, r.h - 0.006), at0(a + 1, R - 1.5, r.h - 0.006)], 0.5, 1)
      quad(m, ceilMat, [at0(a, R - 1.5, r.h + WALL + 0.006), at0(a + 1, R - 1.5, r.h + WALL + 0.006), at0(a + 1, R + 0.2, r.h + WALL + 0.006), at0(a, R + 0.2, r.h + WALL + 0.006)], WALL, -1)
    }
    const n = Math.round((Math.PI * 2 * R) / 5.2)
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * Math.PI * 2, x = r.x + Math.sin(a) * (R - 0.3), z = r.z + Math.cos(a) * (R - 0.3)
      // the warden's far wall keeps its mural clear
      if (circle.doorway(x, z) < 2 || (r === plan.wardenRoom && Math.cos(a - [Math.PI, Math.PI / 2, -Math.PI / 2][r.dir]) > 0.93)) continue
      const yaw = a + Math.PI
      block(wallMat, x, r.h - 0.2, z, 1.35, 0.95, 1.15, yaw, r.h)
      block(wallMat, x, r.h + 0.75, z, 0.9, 5.7, 0.75, yaw, r.h)
      block(bandMat, x, r.h + 2.66, z, 1.05, 0.9, 0.9, yaw, r.h, r.h + 2.66)
      block(wallMat, x, r.h + 6.45, z, 1.35, 0.45, 1.2, yaw, r.h)
      block(wallMat, x - Math.sin(a) * 0.45, r.h + 6.9, z - Math.cos(a) * 0.45, 0.7, 1.7, 1.5, yaw, r.h)
    }
  }
  // ribs under the ceiling: something up there for the torchlight to find
  for (const r of plan.rooms) {
    if (r.round) continue
    const deep = r.dir === 0 ? r.d : r.w, wide = r.dir === 0 ? r.w : r.d
    for (let a = -deep / 2 + 3; a < deep / 2 - 1; a += 5.5) {
      const x = r.dir === 0 ? r.x : r.x + a, z = r.dir === 0 ? r.z + a : r.z, yaw = r.dir === 0 ? 0 : Math.PI / 2
      block(wallMat, x, r.h + 6.9, z, wide, 0.55, 0.8, yaw, r.h)
      block(wallMat, x, r.h + 7.4, z, wide, 0.4, 0.5, yaw, r.h)
    }
  }
  for (const p of plan.pillars) {
    const y = p.y, s = p.s, top = p.broken ? 2.1 : WALL
    block(wallMat, p.x, y - 0.3, p.z, 1.5 * s, 0.68, 1.5 * s, 0, y)
    block(wallMat, p.x, y + 0.38, p.z, 1.22 * s, 0.24, 1.22 * s, 0, y)
    m.add(wallMat, drum, new T.Matrix4().compose(new T.Vector3(p.x, y + 0.6, p.z), new T.Quaternion(), new T.Vector3(1.05 * s, top - 0.6, 1.05 * s)), y)
    if (p.broken) {
      block(wallMat, p.x + 0.12 * s, y + top, p.z - 0.1 * s, 0.7 * s, 0.34, 0.66 * s, 0.6, y)
      continue
    }
    block(bandMat, p.x, y + 2.66, p.z, 1.2 * s, 0.9, 1.2 * s, 0, y, y + 2.66)
    block(wallMat, p.x, y + 3.56, p.z, 1.34 * s, 0.22, 1.34 * s, 0, y)
    block(wallMat, p.x, y + 5.9, p.z, 1.3 * s, 0.32, 1.3 * s, 0, y)
    block(wallMat, p.x, y + 6.22, p.z, 1.7 * s, 0.5, 1.7 * s, 0, y)
  }

  // ---------------------------------------------------------------- props of the plan
  const scatter = new Scatter()
  // rubble is part of the masonry: the wall's tint, and none of the bright edge people and loot get
  const dulled = new Map<T.Material, T.Material>()
  const dull = (parts: PropPart[]) =>
    parts.map((p) => {
      let mat = dulled.get(p.material)
      if (!mat) {
        const c = own((p.material as T.MeshStandardMaterial).clone())
        c.color.multiply(new T.Color(theme.wallTint).multiplyScalar(0.6))
        Object.assign(c, { defines: { STANDARD: '', FIELD_STONE: '' } })
        dulled.set(p.material, (mat = c))
      }
      return { ...p, material: mat }
    })
  const aged = new Map<string, PropPart[]>(), standing: typeof plan.props = []
  /** where the body of a standing model starts over its middle: stray fin tips are not counted */
  const bellyOf = (parts: PropPart[], p: { x: number; y: number; z: number; yaw: number; s: number }) => {
    const up = stand(parts, p.x, p.y, p.z, p.yaw, p.s), seat = new T.Matrix4(), v = new T.Vector3(), low: number[] = []
    for (const part of parts) {
      const at = part.geometry.attributes.position
      seat.multiplyMatrices(up, part.matrix)
      for (let i = 0; i < at.count; i++) if (Math.hypot(v.fromBufferAttribute(at, i).applyMatrix4(seat).x - p.x, v.z - p.z) < p.s * 0.2) low.push(v.y)
    }
    return low.sort((a, b) => a - b)[low.length >> 3] ?? p.y
  }
  plan.props.forEach((p, n) => {
    const floor = floorAt(p.x, p.z)
    // idols stand on a stepped plinth
    if (p.y - floor > 0.15 && p.model !== 'flame-lion') {
      const h = p.y - floor, w = Math.max(0.6, p.s * 0.55)
      block(wallMat, p.x, floor - 0.1, p.z, w + 0.35, 0.3, w + 0.35, p.yaw, floor)
      block(wallMat, p.x, floor + 0.2, p.z, w, Math.max(0.05, h - 0.34), w, p.yaw, floor)
      block(bandMat, p.x, p.y - 0.14, p.z, w + 0.2, 0.14, w + 0.2, p.yaw, floor, p.y - 0.5)
    }
    if (p.model === 'idol-manta' || p.model === 'idol-whale' || p.model === 'idol-shark') {
      // a floor holds one great beast, the warden's; elsewhere a carved stone keeps the plinth
      if (p.s < 3 || !depth.props[p.model]) return void standing.push(p)
      let parts = aged.get(p.model)
      if (!parts)
        aged.set(p.model, (parts = depth.props[p.model].map((part) => {
          const mat = own(fieldLit((part.material as T.MeshStandardMaterial).clone()))
          mat.color.multiply(new T.Color(0xc79a5c))
          mat.roughness = 0.82
          mat.metalness = 0.3
          Object.assign(mat, { defines: { STANDARD: '', FIELD_STONE: '' } })
          return { ...part, material: mat }
        })))
      // a whale sits in its own wave; a shark swims well clear of its foot and needs a post up to the belly
      const belly = bellyOf(parts, p) + 0.12, w = p.s * 0.22
      if (belly - p.y > 0.8) {
        block(wallMat, p.x, p.y, p.z, w, belly - p.y - 0.2, w, p.yaw, floor)
        block(bandMat, p.x, belly - 0.2, p.z, w * 1.9, 0.22, w * 1.5, p.yaw, floor, p.y)
      }
      return scatter.put(`aged-${p.model}`, parts, p.x, p.y, p.z, p.yaw, p.s)
    }
    const stones = depth.stones[p.model]
    scatter.put(stones ? `${p.model}${n % (stones.length || 1)}` : p.model, stones ? stones[(p.node ?? n) % stones.length] : depth.props[p.model], p.x, p.y, p.z, p.yaw, p.s)
  })

  // ---------------------------------------------------------------- the carved kit and the growth of the place
  const carved = new Map<string, T.Group>()
  const kitHeight = new Map<string, number>()
  const kitFoot = new Map<string, number>()
  const lighter = new Map<string, T.Object3D>()
  /** `stood`: the model's lowest point goes on y, whatever its origin */
  const carve = (name: string, x: number, y: number, z: number, h: number, yaw: number, stood = false) => {
    const source = kit.getObjectByName(name)
    if (!source) return
    let native = kitHeight.get(name)
    if (!native) {
      const b = new T.Box3().setFromObject(source)
      kitHeight.set(name, (native = Math.max(0.01, b.max.y - b.min.y)))
      kitFoot.set(name, b.min.y - source.getWorldPosition(new T.Vector3()).y)
    }
    let light = lighter.get(name)
    if (!light) {
      // the village carvings are 10k triangles a stone, and a temple stands dozens of them
      lighter.set(name, (light = source.clone()))
      light.traverse((o) => {
        if (!(o instanceof T.Mesh) || Array.isArray(o.material) || !o.geometry.index) return
        const copy = own(new T.BufferGeometry()) // its own corners: disposing it must not touch the village's
        for (const [k, a] of Object.entries((o.geometry as T.BufferGeometry).attributes)) copy.setAttribute(k, a.clone())
        copy.setIndex(o.geometry.index.clone())
        lighten(copy, low ? 900 : 3000)
        o.geometry = copy
      })
    }
    const key = `${Math.floor(x / CHUNK)}:${Math.floor(z / CHUNK)}`
    let g = carved.get(key)
    if (!g) carved.set(key, (g = new T.Group()))
    install(g, light, { x, z }, stood ? y - (kitFoot.get(name)! * h) / native : y, yaw, h / native)
  }
  for (const p of standing) carve('WatchStone', p.x, p.y, p.z, p.s * 0.95, p.yaw, true)
  const wet = site === 1 || site === 3
  const thin = low ? 0.5 : 1
  const taken = [...plan.torches, ...plan.props, ...plan.urns, ...plan.chests, ...plan.steles]
  const free = (x: number, z: number, r: number) => !taken.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < r * r)
  for (const e of walls) {
    if (plan.grid[e.cell] !== FLOOR) continue
    const ex = e.x + e.tx * 0.5, ez = e.z + e.tz * 0.5, round = circle.of(e.cell), c = round && circle.snap(round, ex, ez)
    const x = c ? c.x : ex, z = c ? c.z : ez, y = floorAt(ex + e.nx * 0.5, ez + e.nz * 0.5), yaw = Math.atan2(e.nx, e.nz)
    const roll = hash(x * 1.7, z * 2.3 + e.nx), size = hash(z, x)
    const owner = plan.owner[e.cell], room = owner < 1000 ? plan.rooms[owner] : undefined
    if (roll < 0.075 * thin && !(low && site === 6)) { // the basalt scan is 10k triangles a rock
      const set = site === 6 ? undefined : depth.stones[wet && size > 0.5 ? 'rock-reef-set' : 'rock-moss-set']
      const n = Math.floor(roll * 997)
      const rock = set ? set[n % set.length] : depth.props['rock-basalt']
      scatter.put(set ? `rubble${wet && size > 0.5}${n % set.length}` : 'basalt', rock && dull(rock), x + e.nx * 0.1, y - 0.06, z + e.nz * 0.1, roll * 90, 0.2 + size * size * 0.55)
    } else if (theme.roots && roll < 0.075 * thin + 0.06 && free(x, z, 1.4)) {
      const mass = size > 0.72 && depth.props['root-mass']
      scatter.put(mass ? 'mass' : 'root', mass || depth.props['root-single'], x + e.nx * (mass ? 0.25 : -0.12), y - 0.08, z + e.nz * (mass ? 0.25 : -0.12), yaw + (size - 0.5) * 0.7, mass ? 1.8 : 1.1 + size * 1.3)
    } else if (room && roll > 0.987 && free(x, z, 1.6)) {
      for (let k = 0; k < (low ? 1 : 2); k++)
        carve('Vessel', x + e.nx * 0.12 + e.tx * (k - 1) * 0.42, y, z + e.nz * 0.12 + e.tz * (k - 1) * 0.42, 0.35 + hash(k, x) * 0.55, roll * 40 + k, true)
    } else if (room && !round && roll > 0.93 && roll < 0.958 && free(x, z, 2.2)) {
      carve('SunRelief', x + e.nx * 0.18, y + 0.75, z + e.nz * 0.18, 1.5, yaw)
      taken.push({ x, z } as (typeof taken)[number])
    }
  }
  // watch stones in the inner corners of the rooms
  for (const r of plan.rooms) {
    if (r.round) continue
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = r.x + sx * (r.w / 2 - 0.55), z = r.z + sz * (r.d / 2 - 0.55)
        if (plan.tile(x, z) !== FLOOR || plan.tile(x + sx, z) !== SOLID || plan.tile(x, z + sz) !== SOLID || !free(x, z, 1.1)) continue
        carve('WatchStone', x, floorAt(x, z) - 0.12, z, r.kind === 'boss' || r.kind === 'arena' ? 3.4 : 2.3, Math.atan2(-sx, -sz))
      }
  }

  // ---------------------------------------------------------------- seals, mural, the way out
  const disc = (p: Point, radius: number) => {
    const g = new T.CircleGeometry(radius, 48).rotateX(-Math.PI / 2)
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i))
    g.setAttribute('rise', new T.Float32BufferAttribute(new Array(uv.count).fill(0.5), 1))
    const mesh = new T.Mesh(own(g), sealMat)
    mesh.position.set(p.x, floorAt(p.x, p.z) + 0.012, p.z)
    mesh.receiveShadow = true
    group.add(mesh)
    // bronze, not gold: a bright wheel underfoot reads as a telegraph
    const rim = new T.Mesh(own(new T.TorusGeometry(radius + 0.06, 0.05, 5, 64).rotateX(Math.PI / 2)), bronze)
    rim.position.copy(mesh.position)
    group.add(rim)
  }
  const warden = plan.wardenRoom, rite = plan.riteRoom
  disc(warden, Math.min(4.2, warden.w / 2 - 3))
  if (plan.floor(rite) === rite.h && plan.tile(rite.x, rite.z) === FLOOR) disc(rite, 2.8)

  const forward = (r: Room) => (r.dir === 0 ? [0, -1] : r.dir === 1 ? [1, 0] : [-1, 0]) as [number, number]
  {
    const [fx, fz] = forward(warden)
    const p = { x: warden.x, z: warden.z }
    while (plan.tile(p.x + fx * 0.5, p.z + fz * 0.5) !== SOLID) (p.x += fx * 0.5), (p.z += fz * 0.5)
    // flush to the cell border
    if (warden.round) (p.x = warden.x + fx * (warden.w / 2 + 0.55)), (p.z = warden.z + fz * (warden.w / 2 + 0.55))
    else if (fz) p.z = fz < 0 ? Math.floor(p.z) : Math.ceil(p.z)
    else p.x = fx < 0 ? Math.floor(p.x - OX) + OX : Math.ceil(p.x - OX) + OX
    const y = warden.h, yaw = Math.atan2(-fx, -fz), width = 9.2, tall = (width * 714) / 2048
    const mat = own(fieldLit(new T.MeshStandardMaterial({ map: mural.map, normalMap: mural.normalMap, color: gilt.getHex(), roughness: 0.66, metalness: 0.18 })))
    const panel = new T.Mesh(own(new T.PlaneGeometry(width, tall)), mat)
    panel.position.set(p.x - fx * 0.34, y + 1.5 + tall / 2, p.z - fz * 0.34)
    panel.rotation.y = yaw
    panel.receiveShadow = true
    group.add(panel)
    const ax = -fz, az = fx
    const frame = (o: number, lift: number, w: number, h: number) => block(wallMat, p.x + ax * o - fx * 0.2, y + lift, p.z + az * o - fz * 0.2, w, h, 0.42, yaw, y)
    frame(0, 1.1, width + 1.2, 0.4)
    frame(0, 1.5 + tall, width + 1.2, 0.45)
    for (const s of [-1, 1]) frame((s * (width + 0.6)) / 2, 0, 0.62, 2.2 + tall)
    for (const s of [-1, 1]) carve('WatchStone', p.x + ax * s * (width / 2 + 1.5) - fx * 0.6, y - 0.1, p.z + az * s * (width / 2 + 1.5) - fz * 0.6, 3.6, yaw)
    carve('SunRelief', p.x - fx * 0.45, y + 2.4 + tall, p.z - fz * 0.45, 2.1, yaw)
  }
  // the exit: a lit doorway behind the hero as he comes in
  const daylight = own(beamMaterial(0xfff0d0, 0.2, true))
  daylight.side = T.FrontSide // seen from inside only: the camera often stands behind it
  {
    const { spawnYaw } = dungeon
    const fx = Math.sin(spawnYaw), fz = -Math.cos(spawnYaw), ax = -fz, az = fx, yaw = Math.atan2(fx, fz)
    // flush against the wall behind the way out, so the camera never has to look through it
    const exit = { x: dungeon.exit.x, z: dungeon.exit.z }
    while (plan.tile(exit.x - fx * 0.3, exit.z - fz * 0.3) !== SOLID) (exit.x -= fx * 0.3), (exit.z -= fz * 0.3)
    const y = floorAt(exit.x, exit.z)
    for (const s of [-1, 1]) {
      block(wallMat, exit.x + ax * s * 1.45, y, exit.z + az * s * 1.45, 0.7, 3.6, 0.7, yaw, y)
      block(bandMat, exit.x + ax * s * 1.45, y + 2.66, exit.z + az * s * 1.45, 0.8, 0.9, 0.8, yaw, y, y + 2.66)
    }
    block(wallMat, exit.x, y + 3.6, exit.z, 4, 0.55, 0.9, yaw, y)
    carve('SunRelief', exit.x, y + 4.15, exit.z, 1.2, yaw)
    const door = new T.Mesh(own(new T.PlaneGeometry(2.2, 3.6)), daylight)
    door.position.set(exit.x, y + 1.8, exit.z)
    door.rotation.y = yaw
    group.add(door)
  }

  // ---------------------------------------------------------------- shafts of light
  const beam = own(beamMaterial(theme.moon, 0.3))
  const shaftGeo = own(new T.CylinderGeometry(0.55, 1, 1, 24, 1, true).translate(0, 0.5, 0))
  const shaft = (p: Point | null | undefined, r: number, mat: T.Material = beam) => {
    if (!p) return
    const mesh = new T.Mesh(shaftGeo, mat)
    mesh.position.set(p.x, floorAt(p.x, p.z), p.z)
    mesh.scale.set(r, WALL, r)
    mesh.renderOrder = 3
    group.add(mesh)
  }
  shaft(warden, 2.9)
  shaft(plan.font, 1.5)
  shaft(plan.altar, 1.4)
  const on = plan.links.find((l) => l.a === 0 || l.b === 0)!
  shaft({ x: (on.x0 + on.x1) / 2, z: plan.rooms[0].z - plan.rooms[0].d / 2 + 1.7 }, 2.5, own(beamMaterial(0xffd08a, 0.4, false, 0.06)))
  const hue: Partial<Record<Room['kind'], number>> = { secret: 0xffc45a, font: 0x46e0d0, shrine: 0xff8a4a, vault: 0x7aa8ff }
  const hues = new Map<number, T.Material>()
  for (const r of plan.rooms) {
    const color = hue[r.kind]
    if (color === undefined) continue
    let mat = hues.get(color)
    if (!mat) hues.set(color, (mat = own(beamMaterial(color, 0.36, false, 0.06))))
    shaft(r, r.kind === 'font' ? 2 : 2.6, mat)
  }

  // ---------------------------------------------------------------- water and the drop
  const surface = own(ripples())
  const water = own(fieldLit(new T.MeshStandardMaterial({ color: new T.Color(theme.mist).multiplyScalar(0.55), roughness: 0.06, metalness: 0.4, transparent: true, opacity: 0.66, depthWrite: false, normalMap: surface, normalScale: new T.Vector2(0.35, 0.35), envMapIntensity: 1.6 })))
  Object.assign(water, { defines: { STANDARD: '', FIELD_STONE: '' } })
  if (theme.water > 0) {
    // a film over every room, cell by cell so it stops at the drops: ankle water that mirrors the torches
    const film = own(new T.ShaderMaterial({ uniforms: { tint: { value: new T.Color(theme.mist) }, time: glow.uNow }, vertexShader: FILM.vertex, fragmentShader: FILM.fragment, transparent: true, depthWrite: false }))
    const lift = 0.02 + theme.water * 0.5
    const wet = new Map<number, number[]>(), spots: number[] = []
    for (let k = 0; k < D; k++)
      for (let i = 0; i < W; i++) {
        const n = k * W + i, id = plan.owner[n], r = plan.rooms[id]
        if (plan.grid[n] !== FLOOR || !r) continue
        let v = wet.get(id)
        if (!v) wet.set(id, (v = []))
        const x = OX + i, z = OZ + k, y = r.h + lift
        v.push(x, y, z, x, y, z + 1, x + 1, y, z + 1, x, y, z, x + 1, y, z + 1, x + 1, y, z)
        if (site === 1 && !low && hash(i, k) < 0.16) spots.push(x + hash(k, i), y + 0.012, z + hash(i + 3, k), hash(k + 5, i))
      }
    for (const v of wet.values()) {
      const g = own(new T.BufferGeometry())
      g.setAttribute('position', new T.Float32BufferAttribute(v, 3))
      group.add(new T.Mesh(g, film))
    }
    if (site === 1) {
      const tint = { value: new T.Color(0x9fc8d8) }
      const drops = (shader: { vertex: string; fragment: string }, name: string, size: number, data: number[]) => {
        const g = own(new T.InstancedBufferGeometry()), quad = own(new T.PlaneGeometry(2, 2))
        g.index = quad.index
        g.setAttribute('position', quad.attributes.position)
        g.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(data), size))
        g.instanceCount = data.length / size
        const mesh = new T.Mesh(g, own(new T.ShaderMaterial({ uniforms: { tint, time: glow.uNow }, vertexShader: shader.vertex, fragmentShader: shader.fragment, transparent: true, depthWrite: false, blending: T.AdditiveBlending })))
        mesh.frustumCulled = false
        mesh.renderOrder = 4
        group.add(mesh)
      }
      drops(RAIN, 'seed', 3, Array.from({ length: (low ? 260 : 900) * 3 }, (_, i) => hash(i, 17)))
      if (spots.length) drops(SPLASH, 'spot', 4, spots)
    }
  }
  for (const r of plan.rooms) {
    // the sunk corners of the other temples' flooded halls
    const flooded = r.kind === 'flood'
    if (theme.water > 0 || !flooded) continue
    const g = own(r.round ? new T.CircleGeometry(r.w / 2 - 0.1, 40) : new T.PlaneGeometry(r.w - 0.1, r.d - 0.1))
    const pool = new T.Mesh(g.rotateX(-Math.PI / 2), water)
    pool.position.set(r.x, r.h + (flooded ? Math.max(-0.16, theme.water) : theme.water), r.z)
    group.add(pool)
  }
  const pits = new Map<number, T.Box3>()
  for (let k = 0; k < D; k++)
    for (let i = 0; i < W; i++) {
      const n = k * W + i
      if (plan.grid[n] !== PIT) continue
      const key = plan.owner[n] >= 0 ? plan.owner[n] : -1
      let b = pits.get(key)
      if (!b) pits.set(key, (b = new T.Box3()))
      b.expandByPoint(new T.Vector3(OX + i, plan.high[n], OZ + k)).expandByPoint(new T.Vector3(OX + i + 1, plan.high[n], OZ + k + 1))
    }
  if (pits.size) {
    const flat = own(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
    const veil = own(new T.MeshBasicMaterial({ color: theme.lava ? 0x2a0802 : theme.fog, transparent: true, opacity: theme.lava ? 0.14 : 0.55, depthWrite: false }))
    const bed = own(
      theme.lava
        ? new T.ShaderMaterial({
            uniforms: { time: glow.uNow },
            vertexShader: `varying vec3 w; void main() { w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
            fragmentShader: `uniform float time; varying vec3 w;
            float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
            void main() {
              vec2 p = w.xz * .32 + vec2(n(w.xz * .11 + time * .03), n(w.xz * .13 - time * .025)) * 2.4;
              float crack = 1. - smoothstep(0., .22, abs(n(p + time * .045) - .5));
              float hot = n(w.xz * .09 + time * .04);
              gl_FragColor = vec4(vec3(.09, .012, .004) + vec3(3.4, .75, .08) * crack * (.35 + hot) + vec3(.5, .06, .0) * hot * hot, 1.);
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }`,
          })
        : new T.MeshBasicMaterial({ color: 0x010203, fog: false }),
    )
    for (const b of pits.values()) {
      const size = b.getSize(new T.Vector3()), mid = b.getCenter(new T.Vector3())
      for (const [drop, mat] of theme.lava ? ([[-3.4, bed]] as const) : ([[-12.4, bed], [-7.5, veil], [-4.2, veil]] as const)) {
        const mesh = new T.Mesh(flat, mat)
        mesh.position.set(mid.x, b.min.y + drop, mid.z)
        mesh.scale.set(size.x, 1, size.z)
        group.add(mesh)
      }
    }
  }

  // ---------------------------------------------------------------- flames
  const flames: number[] = []
  const flame = (x: number, y: number, z: number, size: number) => flames.push(x, y, z, size)
  const cup = own(new T.LatheGeometry([[0.09, 0], [0.11, 0.03], [0.07, 0.07], [0.19, 0.17], [0.23, 0.27], [0.25, 0.28], [0.24, 0.31], [0.2, 0.3], [0, 0.24]].map(([r, y]) => new T.Vector2(r, y)), low ? 8 : 14))
  const tallow = own(fieldLit(new T.MeshStandardMaterial({ color: 0xcdbb90, roughness: 0.7 })))
  const wax = own(new T.CylinderGeometry(0.035, 0.04, 1, 6).translate(0, 0.5, 0))
  const warm: number[] = [] // x, y, z of each great brazier
  for (let t of plan.torches) {
    const floor = floorAt(t.x, t.z)
    if (t.kind === 'wall') {
      // the flame follows its wall out to the circle
      const r = circle.of(plan.at(t.x, t.z)), c = r && circle.snap(r, t.x - t.nx * 0.08, t.z - t.nz * 0.08)
      if (c) t = { ...t, x: c.x + t.nx * 0.08, z: c.z + t.nz * 0.08 }
      const fx = t.x + t.nx * 0.3, fz = t.z + t.nz * 0.3
      m.add(wallMat, cup, at(fx, t.y + 0.1, fz), floor)
      // the fire bowl stands on a stepped console of carved stone
      const face = Math.atan2(t.nx, t.nz)
      const step = (mat: T.Material, y: number, w: number, h: number, d: number) => block(mat, t.x + (t.nx * d) / 2 - t.nx * 0.05, t.y + y, t.z + (t.nz * d) / 2 - t.nz * 0.05, w, h, d, face, floor, t.y - 0.32)
      step(wallMat, -0.02, 0.62, 0.12, 0.62)
      step(bandMat, -0.32, 0.5, 0.3, 0.46)
      step(wallMat, -0.5, 0.34, 0.18, 0.3)
      step(wallMat, -0.64, 0.2, 0.14, 0.16)
      if (t.lit) flame(fx, t.y + 0.38, fz, 1.15)
    } else if (t.kind === 'brazier') {
      // in the first room the fire pits stand on carved plinths, waist high and twice the fire
      const first = plan.rooms[0], tall = Math.abs(t.x - first.x) < first.w / 2 && Math.abs(t.z - first.z) < first.d / 2
      const lift = tall ? 0.95 : 0
      if (tall) {
        block(wallMat, t.x, floor, t.z, 0.8, 0.8, 0.8, 0, floor)
        block(bandMat, t.x, floor + 0.72, t.z, 1.05, 0.26, 1.05, 0, floor, floor + 0.72)
        warm.push(t.x, floor, t.z)
      }
      scatter.put('brazier', depth.props['brazier-stone-ring'] && dull(depth.props['brazier-stone-ring']), t.x, floor + lift, t.z, hash(t.x, t.z) * 6, 0.9)
      // the fire pit is flat: the fire stands in it, not at waist height over it
      if (t.lit) flame(t.x, floor + lift + (tall ? 0.8 : 0.55), t.z, tall ? 3.1 : 1.5), flame(t.x + 0.13, floor + lift + 0.42, t.z - 0.1, tall ? 1.9 : 0.8)
    } else
      for (let k = 0; k < 3; k++) {
        const x = t.x + Math.cos(k * 2.3 + t.x) * 0.16, z = t.z + Math.sin(k * 2.3 + t.x) * 0.16, h = 0.14 + hash(k, t.z) * 0.2
        m.add(tallow, wax, new T.Matrix4().compose(new T.Vector3(x, floor, z), new T.Quaternion(), new T.Vector3(1, h, 1)), floor)
        if (t.lit) flame(x, floor + h + 0.07, z, 0.28)
      }
  }
  // the great fires colour the floor round them, whatever pale light the temple itself casts
  if (warm.length) {
    const g = own(new T.RingGeometry(0.001, 3.2, 32, 4).rotateX(-Math.PI / 2)), p = g.attributes.position, c = new T.Color(0xff9428), tones: number[] = []
    for (let i = 0; i < p.count; i++) {
      const k = 0.22 * (1 - Math.min(1, Math.hypot(p.getX(i), p.getZ(i)) / 3.2)) ** 1.6
      tones.push(c.r * k, c.g * k, c.b * k)
    }
    g.setAttribute('color', new T.Float32BufferAttribute(tones, 3))
    const pools = new T.InstancedMesh(g, own(new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending })), warm.length / 3)
    for (let i = 0; i < pools.count; i++) pools.setMatrixAt(i, new T.Matrix4().makeTranslation(warm[i * 3], warm[i * 3 + 1] + 0.03, warm[i * 3 + 2]))
    pools.computeBoundingSphere()
    pools.renderOrder = 2
    group.add(pools)
  }

  // ---------------------------------------------------------------- each temple's own set
  dress({ plan, depth, theme, m, scatter, block, flame, own, low, site, group, bronze, gold, wallMat, bandMat, carve, disc })

  const flameGeo = own(new T.InstancedBufferGeometry())
  const card = new T.PlaneGeometry(2, 2)
  flameGeo.index = card.index
  flameGeo.setAttribute('position', card.attributes.position)
  flameGeo.setAttribute('flame', new T.InstancedBufferAttribute(new Float32Array(flames), 4))
  flameGeo.instanceCount = flames.length / 4
  const flameMat = own(new T.ShaderMaterial({ uniforms: { tint: { value: new T.Color(theme.fire) }, time: glow.uNow }, vertexShader: FLAME.vertex, fragmentShader: FLAME.fragment, transparent: true, depthWrite: false, blending: T.AdditiveBlending }))
  const fire = new T.Mesh(flameGeo, flameMat)
  fire.frustumCulled = false
  fire.renderOrder = 4
  group.add(fire)

  // ---------------------------------------------------------------- breakables
  const jars = [...new Set(plan.urns.map((u) => u.model))].flatMap((model) => {
    const parts = depth.props[model]
    if (!parts) return []
    const urns = plan.urns.filter((u) => u.model === model)
    const meshes = propInstances(parts, urns.map((u) => stand(parts, u.x, u.y, u.z, u.yaw, u.s)))
    meshes.forEach((mesh) => {
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
    })
    return [{ urns, meshes, broken: urns.map(() => false) }]
  })
  const nothing = new T.Matrix4().makeScale(0, 0, 0)

  // ---------------------------------------------------------------- story cages
  const cages: T.Group[] = []
  const cagePoints = !dungeon.story ? undefined : site === 5 ? dungeon.anchor('3-2', 2) : site === 7 ? dungeon.anchor('4-4', 1) : undefined
  if (cagePoints) {
    const bar = own(new T.CylinderGeometry(0.041, 0.041, 2, 6)), hoop = own(new T.TorusGeometry(0.84, 0.054, 4, 15).rotateX(Math.PI / 2))
    for (const p of cagePoints) {
      const cage = new T.Group()
      cage.position.set(p.x, floorAt(p.x, p.z), p.z)
      const zemi = kit.getObjectByName('SunRelief')
      if (zemi) install(cage, zemi, { x: 0, z: 0 }, 1, p.x > 0 ? -1.2 : 1.2, 0.76)
      for (let n = 0; n < 8; n++) {
        const o = new T.Mesh(bar, bronze)
        o.position.set(0.84 * Math.cos((n * Math.PI) / 4), 1, 0.84 * Math.sin((n * Math.PI) / 4))
        cage.add(o)
      }
      for (const y of [0.22, 1.81]) {
        const o = new T.Mesh(hoop, bronze)
        o.position.y = y
        cage.add(o)
      }
      group.add(cage)
      cages.push(cage)
    }
  }

  const props = culled([...scatter.build(group), ...jars.flatMap((j) => j.meshes)], low)
  const stones: ReturnType<typeof batch>[] = []
  for (const g of carved.values()) {
    g.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      for (const mat of [o.material].flat()) if (mat instanceof T.MeshStandardMaterial) fieldLit(mat, true)
    })
    stones.push(batch(g))
    g.traverse((o) => (o.castShadow = false))
    group.add(g)
  }
  m.build(group, (mat) => mat === bronze) // the relief band lies flush on its wall: its shadow never shows

  // update() gets no camera: a mesh that draws nothing hands it over, a frame late
  let eye: T.Camera | null = null
  const spy = new T.Mesh(own(new T.PlaneGeometry(0, 0)), own(new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false })))
  spy.frustumCulled = false
  spy.onBeforeRender = (_r, _s, camera) => void (eye = camera)
  group.add(spy)
  const seen = new T.Vector3(1e9, 0, 0), facing = new T.Quaternion(), frustum = new T.Frustum(), view = new T.Matrix4()
  let stale = false

  let tick = 0
  return {
    group,
    update(s: Simulation) {
      surface.offset.set(s.time * 0.008, s.time * 0.013)
      if (eye) {
        frustum.setFromProjectionMatrix(view.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse))
        for (const cull of stones) cull(eye, frustum, low)
        if (stale || seen.distanceToSquared(eye.position) > 0.25 || facing.angleTo(eye.quaternion) > 0.05) {
          seen.copy(eye.position)
          facing.copy(eye.quaternion)
          stale = false
          props.run(eye)
        }
      }
      if (tick++ % 12 === 0)
        for (const j of jars)
          j.urns.forEach((u, i) => {
            // a broken pot leaves the plan's solids
            const gone = !plan.urns.includes(u) || !plan.solids.some((v) => Math.abs(v.x - u.x) < 0.02 && Math.abs(v.z - u.z) < 0.02)
            if (gone === j.broken[i]) return
            j.broken[i] = gone
            const m4 = new T.Matrix4()
            j.meshes.forEach((mesh, k) => {
              const set = props.sets.find((p) => p.mesh === mesh)!
              ;(gone ? nothing : m4.multiplyMatrices(stand(depth.props[u.model], u.x, u.y, u.z, u.yaw, u.s), depth.props[u.model][k].matrix)).toArray(set.all, i * 16)
              stale = true
            })
          })
      if (cages.length) {
        const q = s.j, freed = q.flags.includes(site === 7 ? 'araya_free' : 'court_itana')
        // 3-2 appends beats after the cages; once past them all three stay open
        const opened = s.task?.inside && site === 5 ? (s.task.label === 'Open the three cages' ? q.done : 3) : s.task?.inside && s.task.kind === 'touch' ? q.done : 0
        cages.forEach((c, n) => (c.visible = !freed && n >= opened))
      }
    },
    dispose() {
      group.traverse((o) => {
        if (o instanceof T.InstancedMesh) o.dispose() // geometry and material belong to the kit or the library
        else if (o instanceof T.Mesh && o.matrixAutoUpdate === false) o.geometry.dispose()
      })
      card.dispose()
      owned.forEach((o) => o.dispose())
      group.removeFromParent()
    },
  }
}
