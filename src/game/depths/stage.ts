// The temple as built from its Plan: stone shell, carved kit, dressing and flames. Everything static goes into chunked
// meshes so what is behind a wall is culled; moving things (gates, traps, rites, chests) are depths/fx.ts.
import * as T from 'three'
import { batch, install } from '../village'
import { D, FLOOR, GATE, OX, OZ, PIT, SOLID, W, type Room } from '../dungeon-plan'
import type { Dungeon } from '../dungeon'
import type { Point } from '../world'
import type { Simulation } from '../simulation'
import { propInstances, type DepthAssets, type PropPart } from './assets'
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
  bin(material: T.Material, x: number, z: number) {
    const key = `${material.uuid}:${Math.floor(x / CHUNK)}:${Math.floor(z / CHUNK)}`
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
        lower: [[-1, 0, 0], [0, 0.14, 0], [0.42, 0.14, 0], [0.45, 0, 0], [1.6, 0, 0.6], [2.66, 0.1, 0]],
        upper: [[3.6, 0.1, 0], [3.7, 0.18, 0], [3.98, 0.18, 0], [4.02, 0, 0.3], [6, 0, 1], [WALL + 0.1, 0, 1]],
      }
    : {
        lower: [[-1, 0, 0], [0, 0.14, 0], [0.42, 0.14, 0], [0.45, 0, 0.15], [0.95, 0, 1], [1.55, 0, 0.8], [2.15, 0, 1], [2.62, 0, 0.2], [2.66, 0.1, 0]],
        upper: [[3.6, 0.1, 0], [3.7, 0.19, 0], [3.98, 0.19, 0], [4.03, 0, 0.3], [4.8, 0, 1.2], [5.7, 0, 1.6], [6.7, 0, 1.3], [7.6, 0, 1.7], [WALL + 0.1, 0, 1]],
      }
}

function wallSheet(m: Mesher, material: T.Material, e: Edge, rows: readonly Row[], corner: ReturnType<typeof corners>, base: (x: number, z: number) => number, cols: number, vOf?: (h: number) => number) {
  const bin = m.bin(material, e.x, e.z), group = e.nx + e.nz * 3
  const ids = rows.map(([h, proud, rough]) =>
    Array.from({ length: cols + 1 }, (_, i) => {
      const s = i / cols, px = e.x + e.tx * s, pz = e.z + e.tz * s
      const [ix, iz] = i === 0 || i === cols ? corner(px, pz) : [e.nx, e.nz]
      const y = base(px, pz) + h
      // two octaves: broad bulges with a broken surface on them
      const bulge = (o: number) => (noise(px * 0.9 + h * 0.8 + o, pz * 0.9 - h * 0.6) - 0.62) * 0.34 + (noise(px * 2.7 + h * 2.2 + o, pz * 2.7) - 0.5) * 0.13
      const x = px + ix * proud + (rough ? bulge(3) * rough : 0), z = pz + iz * proud + (rough ? bulge(11) * rough : 0)
      return m.v(bin, x, y, z, px * e.tx + pz * e.tz, vOf ? vOf(h) : y, h, group)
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
    for (const { parts, places, tall } of this.sets.values())
      for (const mesh of propInstances(parts, places)) {
        mesh.castShadow = tall
        mesh.receiveShadow = true
        into.add(mesh)
      }
  }
}

const FLAME = {
  vertex: `attribute vec4 flame; varying vec2 v; varying float vSeed;
  void main() {
    v = position.xy; vSeed = fract(flame.x * 7.31 + flame.z * 3.77);
    vec4 mv = modelViewMatrix * vec4(flame.xyz, 1.);
    mv.xy += position.xy * flame.w;
    mv.z += .25; // the halo must not be cut by the wall behind it
    gl_Position = projectionMatrix * mv;
  }`,
  fragment: `uniform vec3 tint; uniform float time; varying vec2 v; varying float vSeed;
  void main() {
    float t = time * (2.1 + vSeed) + vSeed * 40.;
    vec2 p = v * vec2(4.6, 3.1) - vec2(0., .1);
    p.x += sin(p.y * 2.6 - t * 4.) * .2 * clamp(p.y + .6, 0., 1.5);
    p.y *= p.y > 0. ? .62 + .09 * sin(t * 5.3) : 1.5;
    float body = smoothstep(1., .25, length(p * vec2(1. + max(p.y, 0.) * .9, 1.)));
    float core = smoothstep(.75, .1, length((p + vec2(0., .28)) * vec2(1.7, 1.25)));
    float r = length(v);
    float halo = pow(max(0., 1. - r), 2.6) * (.16 + .02 * sin(t * 7.));
    gl_FragColor = vec4(tint * (body * 2.4 + halo) + mix(tint, vec3(1.), .7) * core * 2.6, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
}
/** A soft beam: brightest seen through its middle, fading toward the floor. */
function beamMaterial(color: number, strength: number) {
  return new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color(color) }, time: glow.uNow, strength: { value: strength } },
    vertexShader: `varying vec2 v; varying vec3 n; varying vec3 e; varying vec3 w;
    void main() { v = uv; n = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position, 1.); e = -mv.xyz; w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 tint; uniform float time, strength; varying vec2 v; varying vec3 n, e, w;
    void main() {
      float face = pow(abs(dot(normalize(n), normalize(e))), 2.);
      float motes = .78 + .22 * sin(w.x * 3.1 + w.y * .7 - time * .5) * sin(w.z * 2.3 + time * .31);
      gl_FragColor = vec4(tint, face * smoothstep(0., .35, v.y) * smoothstep(1., .7, v.y) * motes * strength);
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
  const look = { low, over, overTint: theme.overTint, lava: theme.lava, glow: theme.glow }
  const floorMat = own(stone(depth.floor, { ...look, scale: theme.scale[1], tint: theme.floorTint, overlay: theme.overlay, wet: theme.wet }))
  const wallMat = own(stone(depth.wall, { ...look, scale: theme.scale[0], tint: theme.wallTint, overlay: theme.overlay, wet: theme.wet * 0.7, cut: true, relief: 0.05 }))
  const ceilMat = own(stone(depth.wall, { ...look, scale: theme.scale[0] * 1.3, tint: new T.Color(theme.wallTint).multiplyScalar(0.55).getHex(), overlay: theme.overlay * 0.5 }))
  // the carved course: one row of the 4 x 4 glyph sheet is 0.9 m tall
  const gilt = new T.Color(theme.wallTint).lerp(new T.Color(theme.accent), 0.3).multiplyScalar(1.25)
  const bandMat = own(stone(depth.surfaces[theme.band], { low, scale: 3.6, tint: gilt.getHex(), overlay: theme.overlay * 0.25, overTint: theme.overTint, wet: theme.wet * 0.3, metal: 0.22, bump: 1.7, cut: true }))
  const sealSet = depth.surfaces['sun-seal-disc']
  const sealMat = own(stone(sealSet, { low, scale: 1, tint: 0xf0e0c0, bump: 1.6, metal: 0.25, wet: theme.wet * 0.3 }))
  sealMat.polygonOffset = true
  sealMat.polygonOffsetFactor = -2
  const bronze = own(fieldLit(new T.MeshStandardMaterial({ color: 0xa4743a, roughness: 0.45, metalness: 0.7 })))
  const gold = own(fieldLit(new T.MeshStandardMaterial({ color: 0xd8a84a, roughness: 0.4, metalness: 0.65, emissive: 0x241604 })))

  const m = new Mesher()
  floors(m, floorMat, ceilMat, plan)
  const floorAt = (x: number, z: number) => plan.floor({ x, z })
  const rows = profile(low), cols = low ? 1 : 2
  const walls = edges(plan, (t) => t !== SOLID, (t) => t === SOLID)
  const corner = corners(walls)
  for (const e of walls) {
    if (plan.grid[e.cell] === PIT) {
      wallSheet(m, wallMat, e, [[-13, 0, 1], [-6, 0, 1.6], ...rows.lower, ...rows.upper], corner, floorAt, cols)
      continue
    }
    wallSheet(m, wallMat, e, rows.lower, corner, floorAt, cols)
    wallSheet(m, wallMat, e, rows.upper, corner, floorAt, cols)
    const row = Math.floor(hash(e.nx ? e.x : e.z, e.nx * 2 + e.nz) * 4)
    wallSheet(m, bandMat, e, [[2.66, 0.1, 0], [3.6, 0.1, 0]], corner, floorAt, 1, (h) => row * 0.9 + ((h - 2.66) / 0.94) * 0.9)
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
  plan.props.forEach((p, n) => {
    const floor = floorAt(p.x, p.z)
    // idols stand on a stepped plinth
    if (p.y - floor > 0.15 && p.model !== 'flame-lion') {
      const h = p.y - floor, w = Math.max(0.6, p.s * 0.55)
      block(wallMat, p.x, floor - 0.1, p.z, w + 0.35, 0.3, w + 0.35, p.yaw, floor)
      block(wallMat, p.x, floor + 0.2, p.z, w, Math.max(0.05, h - 0.34), w, p.yaw, floor)
      block(bandMat, p.x, p.y - 0.14, p.z, w + 0.2, 0.14, w + 0.2, p.yaw, floor, p.y - 0.5)
    }
    const stones = depth.stones[p.model]
    scatter.put(stones ? `${p.model}${n % (stones.length || 1)}` : p.model, stones ? stones[(p.node ?? n) % stones.length] : depth.props[p.model], p.x, p.y, p.z, p.yaw, p.s)
  })

  // ---------------------------------------------------------------- the carved kit and the growth of the place
  const carved = new Map<string, T.Group>()
  const kitHeight = new Map<string, number>()
  const carve = (name: string, x: number, y: number, z: number, h: number, yaw: number) => {
    const source = kit.getObjectByName(name)
    if (!source) return
    let native = kitHeight.get(name)
    if (!native) kitHeight.set(name, (native = Math.max(0.01, new T.Box3().setFromObject(source).getSize(new T.Vector3()).y)))
    const key = `${Math.floor(x / CHUNK)}:${Math.floor(z / CHUNK)}`
    let g = carved.get(key)
    if (!g) carved.set(key, (g = new T.Group()))
    install(g, source, { x, z }, y, yaw, h / native)
  }
  const wet = site === 1 || site === 3
  const thin = low ? 0.5 : 1
  const taken = [...plan.torches, ...plan.props, ...plan.urns, ...plan.chests, ...plan.steles]
  const free = (x: number, z: number, r: number) => !taken.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < r * r)
  for (const e of walls) {
    if (plan.grid[e.cell] !== FLOOR) continue
    const x = e.x + e.tx * 0.5, z = e.z + e.tz * 0.5, y = floorAt(x, z), yaw = Math.atan2(e.nx, e.nz)
    const roll = hash(x * 1.7, z * 2.3 + e.nx), size = hash(z, x)
    const owner = plan.owner[e.cell], room = owner < 1000 ? plan.rooms[owner] : undefined
    if (roll < 0.075 * thin && !(low && site === 6)) { // the basalt scan is 10k triangles a rock
      const set = site === 6 ? undefined : depth.stones[wet && size > 0.5 ? 'rock-reef-set' : 'rock-moss-set']
      const n = Math.floor(roll * 997)
      const rock = set ? set[n % set.length] : depth.props['rock-basalt']
      scatter.put(set ? `rubble${wet && size > 0.5}${n % set.length}` : 'basalt', rock && dull(rock), x + e.nx * 0.1, y - 0.06, z + e.nz * 0.1, roll * 90, 0.2 + size * size * 0.55)
    } else if (theme.roots && roll < 0.075 * thin + 0.06 && free(x, z, 1.4)) {
      const mass = size > 0.72 && depth.props['root-mass']
      scatter.put(mass ? 'mass' : 'root', mass || depth.props['root-single'], x - e.nx * 0.12, y + (mass ? 1.4 + size : 0), z - e.nz * 0.12, yaw + (size - 0.5) * 0.7, mass ? 1.8 : 1.1 + size * 1.3)
    } else if (room && roll > 0.987 && free(x, z, 1.6)) {
      for (let k = 0; k < (low ? 1 : 2); k++)
        carve('Vessel', x + e.nx * 0.12 + e.tx * (k - 1) * 0.42, y, z + e.nz * 0.12 + e.tz * (k - 1) * 0.42, 0.35 + hash(k, x) * 0.55, roll * 40 + k)
    } else if (room && roll > 0.93 && roll < 0.958 && free(x, z, 2.2)) {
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
    const rim = new T.Mesh(own(new T.TorusGeometry(radius + 0.06, 0.07, 5, 64).rotateX(Math.PI / 2)), gold)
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
    if (fz) p.z = fz < 0 ? Math.floor(p.z) : Math.ceil(p.z)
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
  const daylight = own(beamMaterial(0xfff0d0, 0.2))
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
  const beam = own(beamMaterial(theme.moon, 0.17))
  const shaftGeo = own(new T.CylinderGeometry(0.55, 1, 1, 24, 1, true).translate(0, 0.5, 0))
  const shaft = (p: Point | null | undefined, r: number) => {
    if (!p) return
    const mesh = new T.Mesh(shaftGeo, beam)
    mesh.position.set(p.x, floorAt(p.x, p.z), p.z)
    mesh.scale.set(r, WALL, r)
    mesh.renderOrder = 3
    group.add(mesh)
  }
  shaft(warden, 2.9)
  shaft(plan.font, 1.5)
  shaft(plan.altar, 1.4)

  // ---------------------------------------------------------------- water and the drop
  const surface = own(ripples())
  const water = own(fieldLit(new T.MeshStandardMaterial({ color: new T.Color(theme.mist).multiplyScalar(0.55), roughness: 0.06, metalness: 0.4, transparent: true, opacity: 0.66, depthWrite: false, normalMap: surface, normalScale: new T.Vector2(0.35, 0.35), envMapIntensity: 1.6 })))
  Object.assign(water, { defines: { STANDARD: '', FIELD_STONE: '' } })
  for (const r of plan.rooms) {
    const flooded = r.kind === 'flood'
    if (!flooded && !(theme.water > 0 && (r.kind === 'font' || r.kind === 'sluice' || r.kind === 'hall'))) continue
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
  const cup = own(new T.CylinderGeometry(0.17, 0.07, 0.2, 8))
  const stick = own(new T.CylinderGeometry(0.045, 0.035, 0.6, 6))
  const wax = own(new T.CylinderGeometry(0.035, 0.04, 1, 6).translate(0, 0.5, 0))
  for (const t of plan.torches) {
    const floor = floorAt(t.x, t.z)
    if (t.kind === 'wall') {
      const x = t.x + t.nx * 0.12, z = t.z + t.nz * 0.12
      const tilt = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(t.nx * 0.55, 1, t.nz * 0.55).normalize())
      m.add(bronze, stick, new T.Matrix4().compose(new T.Vector3(x, t.y - 0.12, z), tilt, new T.Vector3(1, 1, 1)), floor)
      const fx = t.x + t.nx * 0.3, fz = t.z + t.nz * 0.3
      m.add(bronze, cup, at(fx, t.y + 0.2, fz), floor)
      if (t.lit) flame(fx, t.y + 0.52, fz, 0.95)
    } else if (t.kind === 'brazier') {
      scatter.put('brazier', depth.props['brazier-stone-ring'] && dull(depth.props['brazier-stone-ring']), t.x, floor, t.z, hash(t.x, t.z) * 6, 0.9)
      if (t.lit) flame(t.x, floor + 1.2, t.z, 1.5), flame(t.x + 0.13, floor + 1.05, t.z - 0.1, 0.8)
    } else
      for (let k = 0; k < 3; k++) {
        const x = t.x + Math.cos(k * 2.3 + t.x) * 0.16, z = t.z + Math.sin(k * 2.3 + t.x) * 0.16, h = 0.14 + hash(k, t.z) * 0.2
        m.add(bronze, wax, new T.Matrix4().compose(new T.Vector3(x, floor, z), new T.Quaternion(), new T.Vector3(1, h, 1)), floor)
        if (t.lit) flame(x, floor + h + 0.07, z, 0.28)
      }
  }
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

  scatter.build(group)
  for (const g of carved.values()) {
    g.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      for (const mat of [o.material].flat()) if (mat instanceof T.MeshStandardMaterial) fieldLit(mat)
    })
    batch(g)
    g.traverse((o) => (o.castShadow = false))
    group.add(g)
  }
  m.build(group, (mat) => mat === bandMat || mat === bronze)

  let tick = 0
  return {
    group,
    update(s: Simulation) {
      surface.offset.set(s.time * 0.008, s.time * 0.013)
      if (tick++ % 12 === 0)
        for (const j of jars)
          j.urns.forEach((u, i) => {
            // a broken pot leaves the plan's solids
            const gone = !plan.urns.includes(u) || !plan.solids.some((v) => Math.abs(v.x - u.x) < 0.02 && Math.abs(v.z - u.z) < 0.02)
            if (gone === j.broken[i]) return
            j.broken[i] = gone
            const m4 = new T.Matrix4()
            j.meshes.forEach((mesh, k) => {
              mesh.setMatrixAt(i, gone ? nothing : m4.multiplyMatrices(stand(depth.props[u.model], u.x, u.y, u.z, u.yaw, u.s), depth.props[u.model][k].matrix))
              mesh.instanceMatrix.needsUpdate = true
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
