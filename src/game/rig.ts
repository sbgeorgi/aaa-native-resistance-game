import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// The human skeleton (0.29). The shipped models are ten rigid parts whose "Hand" pivots at the elbow and "Foot" at the knee; earlier rigs
// added a second bend in the middle of the thigh and upper arm. This one puts every joint where a joint is: hips, two spine joints, neck,
// collarbones, shoulders, elbows, wrists, hips, knees, ankles, toes, plus a braid chain. Skin blends smoothly over each of them.
export const JOINTS = ['Hips', 'Spine', 'Chest', 'Neck', 'Skull', 'ClavL', 'UpperArmL', 'ForearmL', 'PalmL', 'ClavR', 'UpperArmR', 'ForearmR', 'PalmR', 'ThighL', 'ShinL', 'AnkleL', 'ToeL', 'ThighR', 'ShinR', 'AnkleR', 'ToeR'] as const
export type Joint = (typeof JOINTS)[number]
export const BRAID = 5
const PARENT: Record<Joint, Joint | ''> = {
  Hips: '', Spine: 'Hips', Chest: 'Spine', Neck: 'Chest', Skull: 'Neck', ClavL: 'Chest', UpperArmL: 'ClavL', ForearmL: 'UpperArmL', PalmL: 'ForearmL', ClavR: 'Chest', UpperArmR: 'ClavR', ForearmR: 'UpperArmR', PalmR: 'ForearmR',
  ThighL: 'Hips', ShinL: 'ThighL', AnkleL: 'ShinL', ToeL: 'AnkleL', ThighR: 'Hips', ShinR: 'ThighR', AnkleR: 'ShinR', ToeR: 'AnkleR',
}
const S = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
type Bound = { geometry: T.BufferGeometry; material: T.Material; rest: Map<string, T.Vector3>; braid: T.Vector3[] }
const cache = new WeakMap<T.Group, Bound>()

function measure(source: T.Group): Omit<Bound, 'geometry' | 'material'> {
  const at = (n: string) => source.getObjectByName(n)?.getWorldPosition(new T.Vector3()) ?? new T.Vector3()
  const rest = new Map<string, T.Vector3>(), torso = at('Torso'), put = (n: Joint, x: number, y: number, z: number) => rest.set(n, new T.Vector3(x, y, z))
  put('Hips', 0, torso.y - 0.013, 0); put('Spine', 0, torso.y + 0.115, 0.012); put('Chest', 0, torso.y + 0.265, 0.014)
  put('Neck', 0, 1.425, 0.012); put('Skull', 0, 1.515, 0.004)
  for (const s of ['L', 'R'] as const) {
    const k = s === 'L' ? -1 : 1, arm = at('Arm' + s), fore = at('Hand' + s), leg = at('Leg' + s), shin = at('Foot' + s)
    put(`Clav${s}`, 0.035 * k, 1.372, 0.004); put(`UpperArm${s}`, arm.x, arm.y, arm.z); put(`Forearm${s}`, fore.x, fore.y, fore.z)
    put(`Palm${s}`, fore.x + 0.012 * k, fore.y - 0.262, fore.z - 0.016)
    put(`Thigh${s}`, leg.x, leg.y, leg.z); put(`Shin${s}`, shin.x, shin.y, shin.z); put(`Ankle${s}`, shin.x, 0.088, 0.03); put(`Toe${s}`, shin.x, 0.03, -0.098)
  }
  // the braid's centre line, read off the mesh in five slices
  const braid: T.Vector3[] = [], node = source.getObjectByName('Braid')
  if (node instanceof T.Mesh) {
    const pos = node.geometry.attributes.position, box = new T.Box3().setFromBufferAttribute(pos as T.BufferAttribute), h = box.max.y - box.min.y
    for (let i = 0; i <= BRAID; i++) {
      const y = box.max.y - (h * i) / BRAID, c = new T.Vector3()
      let n = 0
      for (let v = 0; v < pos.count; v += 3) if (Math.abs(pos.getY(v) - y) < h * 0.09) { c.add(new T.Vector3(pos.getX(v), pos.getY(v), pos.getZ(v))); n++ }
      braid.push((n ? c.divideScalar(n) : c.set(0, y, 0)).add(at('Braid')))
    }
  }
  return { rest, braid }
}

export function bindFigure(source: T.Group) {
  source.updateMatrixWorld(true)
  let bound = cache.get(source)
  const { rest, braid } = bound ?? measure(source)
  const figure = new T.Group(), bones: T.Bone[] = [], byName = new Map<string, T.Bone>()
  for (const name of JOINTS) {
    const bone = new T.Bone(), parent = PARENT[name]
    bone.name = name === 'Chest' ? 'Ribs' : name // 'Chest' is the socket armour hangs from
    bone.position.copy(rest.get(name)!)
    if (parent) { bone.position.sub(rest.get(parent)!); byName.get(parent)!.add(bone) } else figure.add(bone)
    byName.set(name, bone)
    bones.push(bone)
  }
  for (let i = 0; i < (braid.length ? BRAID : 0); i++) {
    const bone = new T.Bone()
    bone.name = i ? `Braid${i}` : 'Braid'
    bone.position.copy(braid[i]).sub(i ? braid[i - 1] : rest.get('Skull')!)
    ;(i ? byName.get(i > 1 ? `Braid${i - 1}` : 'Braid')! : byName.get('Skull')!).add(bone)
    byName.set(bone.name, bone)
    bones.push(bone)
  }
  // Gear hangs from the names the models use. Each socket sits at the old pivot but rides the real joint (a weapon follows the wrist).
  const socket = (name: string, joint: Joint, node: string, lift = 0) => {
    const o = new T.Object3D(), p = source.getObjectByName(node)
    o.name = name
    if (p) o.position.copy(p.getWorldPosition(new T.Vector3())).sub(rest.get(joint)!)
    o.position.y += lift
    byName.get(joint)!.add(o)
  }
  socket('Torso', 'Chest', 'Torso'); socket('Chest', 'Chest', 'Torso', 0.22); socket('Waist', 'Hips', 'Torso'); socket('Head', 'Skull', 'Head')
  for (const s of ['L', 'R'] as const) {
    socket(`Arm${s}`, `UpperArm${s}`, `Arm${s}`); socket(`Hand${s}`, `Palm${s}`, `Hand${s}`); socket(`Leg${s}`, `Thigh${s}`, `Leg${s}`); socket(`Foot${s}`, `Shin${s}`, `Foot${s}`); socket(`Sole${s}`, `Ankle${s}`, `Foot${s}`)
  }

  if (!bound) {
    const id = (n: Joint) => JOINTS.indexOf(n), parts: T.BufferGeometry[] = []
    let material: T.Material | undefined
    source.traverse((node) => {
      if (!(node instanceof T.Mesh)) return
      material ??= Array.isArray(node.material) ? node.material[0] : node.material
      const g = (node.geometry as T.BufferGeometry).clone().applyMatrix4(node.matrixWorld), pos = g.attributes.position, n = pos.count
      for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) g.deleteAttribute(key)
      if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i))
      if (!g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2))
      if (g.attributes.color && g.attributes.color.itemSize === 4) { const c = g.attributes.color, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.getX(i), c.getY(i), c.getZ(i)], i * 3); g.setAttribute('color', new T.BufferAttribute(a, 3)) }
      else if (!g.attributes.color) g.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3).fill(1), 3))
      else { const c = g.attributes.color, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.getX(i), c.getY(i), c.getZ(i)], i * 3); g.setAttribute('color', new T.BufferAttribute(a, 3)) }
      const skin = new Uint16Array(n * 4), weight = new Float32Array(n * 4), surf = new Float32Array(n * 4), bind = new Float32Array(n * 3), part = node.name, uv = g.attributes.uv, col = g.attributes.color
      const k = /R$/.test(part) ? 'R' : 'L', J = (n: string) => id((n + k) as Joint)
      const elbow = rest.get(`Forearm${k}`)!, wrist = rest.get(`Palm${k}`)!, knee = rest.get(`Shin${k}`)!
      for (let v = 0; v < n; v++) {
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v), w = new Map<number, number>(), add = (j: number, a: number) => { if (a > 0.004) w.set(j, (w.get(j) ?? 0) + a) }
        if (part === 'Braid') {
          const len = braid[0].y - braid[BRAID].y, f = Math.min(BRAID - 1.001, Math.max(0, ((braid[0].y - y) / len) * BRAID)), i = Math.floor(f), t = S(0.25, 1, f - i)
          add(JOINTS.length + i, 1 - t); add(JOINTS.length + Math.min(BRAID - 1, i + 1), t)
        } else if (part === 'Head') {
          const up = S(1.455, 1.535, y); add(id('Skull'), up); add(id('Neck'), 1 - up)
        } else if (/^(Arm|Hand)/.test(part)) {
          const fore = 1 - S(elbow.y - 0.055, elbow.y + 0.055, y), palm = 1 - S(wrist.y - 0.032, wrist.y + 0.032, y), cuff = S(1.33, 1.41, y) * 0.55 + (Math.abs(x) < 0.19 ? 0.25 * S(1.26, 1.34, y) : 0)
          add(J('Clav'), cuff * (1 - fore)); add(J('UpperArm'), (1 - fore) * (1 - cuff)); add(J('Forearm'), fore * (1 - palm)); add(J('Palm'), fore * palm)
        } else if (/^(Leg|Foot)/.test(part)) {
          const low = 1 - S(knee.y - 0.065, knee.y + 0.065, y), foot = 1 - S(0.075, 0.15, y), toe = foot * (1 - S(-0.128, -0.075, z)), hip = S(0.8, 0.925, y) * 0.6
          add(id('Hips'), hip); add(J('Thigh'), (1 - low) * (1 - hip)); add(J('Shin'), low * (1 - foot)); add(J('Ankle'), foot - toe); add(J('Toe'), toe)
        } else {
          // the trunk: hips to spine to chest, softened into the shoulders and neck; cloth below the belt follows the thighs
          const sp = S(0.95, 1.1, y), ch = S(1.09, 1.27, y), neck = S(1.395, 1.47, y) * (1 - S(0.075, 0.12, Math.abs(x))), arm = S(0.165, 0.26, Math.abs(x)) * S(1.2, 1.32, y) * 0.5, skirt = (1 - S(0.6, 0.93, y)) * 0.8, right = S(-0.07, 0.07, x)
          add(id('Hips'), (1 - sp) * (1 - skirt)); add(id('ThighL'), (1 - sp) * skirt * (1 - right)); add(id('ThighR'), (1 - sp) * skirt * right)
          add(id('Spine'), sp * (1 - ch)); add(id('Chest'), sp * ch * (1 - neck) * (1 - arm)); add(id('Neck'), sp * ch * neck)
          add(id(x < 0 ? 'ClavL' : 'ClavR'), sp * ch * (1 - neck) * arm * 0.6); add(id(x < 0 ? 'UpperArmL' : 'UpperArmR'), sp * ch * (1 - neck) * arm * 0.4)
        }
        const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, t) => s + t[1], 0) || 1
        top.forEach(([j, a], i) => { skin[v * 4 + i] = j; weight[v * 4 + i] = a / sum })
        // What this bit of the body is made of, from the atlas tile and the paint: x skin, y cloth, z leather, w metal; none of them = hair
        const tile = Math.min(3, Math.floor(uv.getY(v) * 4)) * 4 + Math.min(3, Math.floor(uv.getX(v) * 4)), r = col.getX(v), gr = col.getY(v), b = col.getZ(v), lum = r * 0.3 + gr * 0.6 + b * 0.1
        if (part === 'Braid' || (part === 'Head' && tile === 0 && lum < 0.075)) { /* hair */ }
        else if (tile === 8 || tile === 14) surf[v * 4 + 3] = 1
        else if (tile === 9 || (tile >= 4 && tile < 8) || tile === 13) surf[v * 4 + 2] = 1
        else if (tile === 0 && r > gr && gr >= b && r - b > 0.045 && lum < 0.72 && part !== 'Torso') surf[v * 4] = 1
        else if (tile === 0 && r > gr && gr > b && r - b > 0.09 && lum > 0.09 && lum < 0.5) surf[v * 4] = 1
        else surf[v * 4 + 1] = 1
        bind.set([x, y, z], v * 3)
      }
      g.setAttribute('skinIndex', new T.BufferAttribute(skin, 4))
      g.setAttribute('skinWeight', new T.BufferAttribute(weight, 4))
      g.setAttribute('aSurf', new T.BufferAttribute(surf, 4))
      g.setAttribute('aBind', new T.BufferAttribute(bind, 3))
      parts.push(g)
    })
    const geometry = mergeGeometries(parts)!
    geometry.computeBoundingSphere()
    parts.forEach((g) => g.dispose())
    cache.set(source, (bound = { geometry, material: material!, rest, braid }))
  }
  const state = bound.material.clone() as T.MeshStandardMaterial
  // Material.clone() drops shader hooks
  state.onBeforeCompile = bound.material.onBeforeCompile
  state.customProgramCacheKey = bound.material.customProgramCacheKey
  const mesh = new T.SkinnedMesh(bound.geometry, state)
  mesh.name = 'GuardianSurface'
  mesh.castShadow = mesh.receiveShadow = true
  mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0.88, 0), 1.9)
  figure.add(mesh)
  figure.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  return { figure, mesh, material: state, bones: byName, rest, braid }
}
