// 0.31 Still things of one island group drawn together: same picture, fewer draws and shaders. Flat-colour parts (the frontier
// kit) of any material share one per grain picture, with colour, roughness, metalness and grain baked into the vertices. Textured
// parts merge only with parts of the very same material. Parts with a hook of their own, glow, see-through or alpha are left.
import * as T from 'three'
import { fieldLit } from './depths/light'
import { grained, grainShade } from './materials'

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'bumpMap', 'alphaMap', 'lightMap', 'envMap', 'displacementMap'] as const
type Std = T.MeshStandardMaterial
type Grain = NonNullable<ReturnType<typeof grained.get>>
type Part = { o: T.Mesh; m: Std; kit: boolean; grain?: Grain }

let plain: string[] | undefined // the cache keys of a material nobody hooked, without and with the temples' light
function partOf(o: T.Object3D): Part | null {
  if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || o instanceof T.SkinnedMesh || o.children.length) return null
  const m = o.material as Std, g = o.geometry as T.BufferGeometry
  if (Array.isArray(m) || !m.isMeshStandardMaterial || o.renderOrder || o.layers.mask !== 1 || !o.frustumCulled || o.onBeforeRender !== T.Object3D.prototype.onBeforeRender) return null
  if (m.transparent || !m.visible || !m.depthWrite || !m.depthTest || !m.colorWrite || m.alphaTest || m.polygonOffset || m.wireframe || m.blending !== T.NormalBlending) return null
  if (!g.attributes.position || !g.attributes.normal || Object.keys(g.morphAttributes).length || g.drawRange.start || g.drawRange.count !== Infinity) return null
  plain ??= [new T.MeshStandardMaterial(), fieldLit(new T.MeshStandardMaterial())].map((x) => x.customProgramCacheKey())
  const key = m.customProgramCacheKey(), grain = key === 'grain' || key === 'grain|field' ? grained.get(m) : undefined
  if (!grain && !plain.includes(key)) return null
  const kit = m.type === 'MeshStandardMaterial' && !m.emissive.getHex() && !MAPS.some((k) => m[k])
  if (!kit && (grain || m.normalMapType !== T.TangentSpaceNormalMap)) return null
  return { o, m, kit, grain }
}

const NONE = new T.Texture() // the key of the kit material that has no grain
const kits = new WeakMap<T.Texture, Map<string, Std>>()
function kitMaterial(map: T.Texture, m: Std) {
  let by = kits.get(map)
  if (!by) kits.set(map, (by = new Map()))
  const look = { side: m.side, flatShading: m.flatShading, envMapIntensity: m.envMapIntensity, fog: m.fog, toneMapped: m.toneMapped, dithering: m.dithering }
  const id = JSON.stringify(look)
  let made = by.get(id)
  if (made) return made
  const rough = map !== NONE
  made = new T.MeshStandardMaterial({ ...look, vertexColors: true })
  made.onBeforeCompile = (shader) => {
    const put = (source: string, chunk: string, text: string) => {
      if (!source.includes(`#include <${chunk}>`)) throw new Error('still-merge: no ' + chunk)
      return source.replace(`#include <${chunk}>`, text)
    }
    let v = put(shader.vertexShader, 'begin_vertex', '#include <begin_vertex>\nvKit = kit;' + (rough ? '\ngrainPoint = grainRest; grainAxis = grainFace;' : ''))
    v = 'attribute vec4 kit; varying vec4 vKit;\n' + (rough ? 'attribute vec3 grainRest, grainFace; varying vec3 grainPoint, grainAxis;\n' : '') + v
    let f = put(shader.fragmentShader, 'roughnessmap_fragment', 'float roughnessFactor = vKit.x;')
    f = put(f, 'metalnessmap_fragment', 'float metalnessFactor = vKit.y;')
    if (rough) {
      shader.uniforms.grainMap = { value: map }
      f = 'varying vec3 grainPoint, grainAxis; uniform sampler2D grainMap;\n' + put(f, 'color_fragment', `#include <color_fragment>\n${grainShade('vKit.z', 'vKit.w')}`)
    }
    shader.vertexShader = v
    shader.fragmentShader = 'varying vec4 vKit;\n' + f
  }
  made.customProgramCacheKey = () => (rough ? 'tb-still-grain' : 'tb-still')
  made.userData.sharedAsset = true
  by.set(id, fieldLit(made))
  return made
}

// files quantize and interleave their attributes; each shared shape is read out once
const decoded = new WeakMap<T.BufferAttribute | T.InterleavedBufferAttribute, Float32Array>()
function floats(a: T.BufferAttribute | T.InterleavedBufferAttribute) {
  let out = decoded.get(a)
  if (!out) {
    decoded.set(a, (out = new Float32Array(a.count * a.itemSize)))
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k)
  }
  return out
}

// The parts as one shape in the group's space
function joined(parts: Part[], toGroup: T.Matrix4, rest: boolean) {
  const shape = (p: Part) => p.o.geometry as T.BufferGeometry, first = shape(parts[0]), kit = parts[0].kit
  let verts = 0, corners = 0
  for (const p of parts) { verts += shape(p).attributes.position.count; corners += shape(p).index?.count ?? shape(p).attributes.position.count }
  const out = new T.BufferGeometry(), index = verts > 65535 ? new Uint32Array(corners) : new Uint16Array(corners)
  const make = (name: string, size: number) => {
    const a = new T.BufferAttribute(new Float32Array(verts * size), size)
    out.setAttribute(name, a)
    return a.array as Float32Array
  }
  const names = kit ? ['position', 'normal'] : Object.keys(first.attributes)
  for (const name of names) make(name, first.attributes[name].itemSize)
  const color = kit ? make('color', 3) : null, values = kit ? make('kit', 4) : null
  // the grain is laid in the part's own space, so it keeps its own place and normal
  const place = kit && rest ? make('grainRest', 3) : null, face = kit && rest ? make('grainFace', 3) : null

  const to = new T.Matrix4(), turn = new T.Matrix3()
  let v = 0, c = 0
  for (const p of parts) {
    const g = shape(p), { m, grain } = p, n = g.attributes.position.count
    to.multiplyMatrices(toGroup, p.o.matrixWorld)
    for (const name of names) {
      const size = g.attributes[name].itemSize, to_ = out.attributes[name].array as Float32Array
      to_.set(floats(g.attributes[name]), v * size)
      const here = new T.BufferAttribute(to_.subarray(v * size, (v + n) * size), size)
      if (name === 'position') here.applyMatrix4(to)
      else if (name === 'normal') here.applyNormalMatrix(turn.getNormalMatrix(to))
      else if (name === 'tangent') here.transformDirection(to)
    }
    if (color && values) {
      const tint = m.vertexColors && g.attributes.color ? floats(g.attributes.color) : null, step = g.attributes.color?.itemSize ?? 3
      for (let i = 0; i < n; i++) {
        color[(v + i) * 3] = m.color.r * (tint ? tint[i * step] : 1)
        color[(v + i) * 3 + 1] = m.color.g * (tint ? tint[i * step + 1] : 1)
        color[(v + i) * 3 + 2] = m.color.b * (tint ? tint[i * step + 2] : 1)
        values[(v + i) * 4] = m.roughness
        values[(v + i) * 4 + 1] = m.metalness
        values[(v + i) * 4 + 2] = grain?.scale ?? 0
        values[(v + i) * 4 + 3] = grain?.depth ?? 0
      }
    }
    place?.set(floats(g.attributes.position), v * 3)
    face?.set(floats(g.attributes.normal), v * 3)
    // a mirrored part keeps its front faces in front
    const mirrored = to.determinant() < 0, count = g.index?.count ?? n
    for (let i = 0; i < count; i++) {
      const k = mirrored && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i
      index[c + i] = v + (g.index ? g.index.getX(k) : k)
    }
    v += n
    c += count
  }
  out.setIndex(new T.BufferAttribute(index, 1))
  return out
}

/** Merges the still meshes under `root` (nothing in `keep` is touched); `cell` metres keeps far ends apart, so they still cull. */
export function mergeStill(root: T.Object3D, keep: ReadonlySet<T.Object3D> = new Set(), cell = Infinity) {
  root.updateMatrixWorld(true)
  const found: Part[] = []
  const walk = (o: T.Object3D) => {
    if (keep.has(o) || !o.visible) return
    const part = partOf(o)
    if (part) found.push(part)
    for (const child of o.children) walk(child)
  }
  for (const child of root.children) walk(child)

  const bins = new Map<string, { parts: Part[]; map?: T.Texture }>(), at = new T.Vector3()
  // grained parts first: a part with no grain joins them with depth 0 rather than cost a draw of its own
  for (const p of found.sort((a, b) => +!a.grain - +!b.grain)) {
    const { o, m } = p, g = o.geometry as T.BufferGeometry
    if (!g.boundingSphere) g.computeBoundingSphere()
    at.copy(g.boundingSphere!.center).applyMatrix4(o.matrixWorld)
    const state = [Math.floor(at.x / cell), Math.floor(at.z / cell), +o.castShadow, +o.receiveShadow].join()
    let key: string
    if (p.kit) {
      const look = [state, m.side, +m.flatShading, m.envMapIntensity, +m.fog, +m.toneMapped, +m.dithering].join()
      key = `${look}|${p.grain ? p.grain.map.uuid : ([...bins.keys()].find((k) => k.startsWith(look + '|'))?.split('|')[1] ?? '')}`
    } else key = `${state}|${m.uuid}|${Object.keys(g.attributes).sort().map((n) => n + g.attributes[n].itemSize).join()}`
    const bin = bins.get(key) ?? { parts: [], map: p.grain?.map }
    bins.set(key, bin)
    bin.parts.push(p)
  }

  const toGroup = root.matrixWorld.clone().invert()
  for (const { parts, map } of bins.values()) {
    if (parts.length < 2) continue
    const first = parts[0], geometry = joined(parts, toGroup, !!map)
    const mesh = new T.Mesh(geometry, first.kit ? kitMaterial(map ?? NONE, first.m) : first.m)
    mesh.name = 'still'
    mesh.castShadow = first.o.castShadow
    mesh.receiveShadow = first.o.receiveShadow
    for (const p of parts) p.o.removeFromParent()
    root.add(mesh)
  }
}
