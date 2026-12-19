import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type BoundMesh = { geometry: T.BufferGeometry; material: T.MeshStandardMaterial }
const rigs = new WeakMap<T.Group, BoundMesh>()

// Keep authored pivots and synthesize smooth Chest/Spine, Elbow, and Knee joints
// while retaining a single SkinnedMesh draw call per character.
export function bindFigure(source: T.Group) {
  source.updateMatrixWorld(true)
  const figure = new T.Group(),
    bones: T.Bone[] = [],
    parts: T.BufferGeometry[] = []
  const cached = rigs.get(source)
  let material: T.MeshStandardMaterial | undefined

  function bind(node: T.Object3D, parent: T.Object3D) {
    const bone = new T.Bone()
    bone.name = node.name
    bone.position.copy(node.position)
    bone.quaternion.copy(node.quaternion)
    bone.scale.copy(node.scale)
    parent.add(bone)
    const id = bones.push(bone) - 1

    let joint: T.Bone | undefined
    let jointId = id
    const limb = /^(Arm|Leg)([LR])$/.exec(node.name)
    const end = limb && source.getObjectByName(`${limb[1] === 'Arm' ? 'Hand' : 'Foot'}${limb[2]}`)
    if (limb && end) {
      joint = new T.Bone()
      joint.name = `${limb[1] === 'Arm' ? 'Elbow' : 'Knee'}${limb[2]}`
      joint.position.copy(node.worldToLocal(end.getWorldPosition(new T.Vector3()))).multiplyScalar(0.51)
      bone.add(joint)
      jointId = bones.push(joint) - 1
    }

    // Virtual upper-spine / ribcage bone inside Torso for realistic mocap counter-rotation & breathing
    let chest: T.Bone | undefined
    let chestId = id
    if (node.name === 'Torso') {
      chest = new T.Bone()
      chest.name = 'Chest'
      chest.position.set(0, 0.22, 0)
      bone.add(chest)
      chestId = bones.push(chest) - 1
    }

    if (node instanceof T.Mesh && !cached) {
      material = node.material as T.MeshStandardMaterial
      const geometry = node.geometry.clone()
      // Normalize attributes so mergeGeometries never fails across subdivided parts
      if (geometry.index) {
        const nonIdx = geometry.toNonIndexed()
        geometry.dispose()
        bindMeshPart(nonIdx, node, id, joint, jointId, chest, chestId, parts)
      } else {
        bindMeshPart(geometry, node, id, joint, jointId, chest, chestId, parts)
      }
    }
    node.children.forEach((child) => bind(child, bone))
  }

  function bindMeshPart(
    geometry: T.BufferGeometry,
    node: T.Mesh,
    id: number,
    joint: T.Bone | undefined,
    jointId: number,
    chest: T.Bone | undefined,
    chestId: number,
    out: T.BufferGeometry[],
  ) {
    // Strip any extra tangent attributes so all parts share identical attribute sets
    for (const key of Object.keys(geometry.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
        geometry.deleteAttribute(key)
      }
    }
    const positions = geometry.attributes.position
    const indices = new Uint16Array(positions.count * 4)
    const weights = new Float32Array(positions.count * 4)
    const q = new T.Vector3()
    for (let v = 0; v < positions.count; v++) {
      q.fromBufferAttribute(positions, v)
      if (joint && joint.position.lengthSq() > 0.0001) {
        const along = q.dot(joint.position) / joint.position.lengthSq()
        const bend = T.MathUtils.smoothstep(along, 0.72, 1.32)
        indices[v * 4] = id
        indices[v * 4 + 1] = jointId
        weights[v * 4] = 1 - bend
        weights[v * 4 + 1] = bend
      } else if (chest) {
        const upper = T.MathUtils.smoothstep(q.y, 0.06, 0.36)
        indices[v * 4] = id
        indices[v * 4 + 1] = chestId
        weights[v * 4] = 1 - upper
        weights[v * 4 + 1] = upper
      } else {
        indices[v * 4] = id
        weights[v * 4] = 1
      }
    }
    geometry.applyMatrix4(node.matrixWorld)
    geometry.setAttribute('skinIndex', new T.BufferAttribute(indices, 4))
    geometry.setAttribute('skinWeight', new T.BufferAttribute(weights, 4))
    out.push(geometry)
  }

  source.children.forEach((node) => bind(node, figure))
  if (!cached) {
    const geometry = mergeGeometries(parts)!
    geometry.computeBoundingSphere()
    parts.forEach((g) => g.dispose())
    rigs.set(source, { geometry, material: material! })
  }
  const bound = rigs.get(source)!,
    state = bound.material.clone()
  // Material.clone() drops shader hooks; without these the people material's skin wrap-light never reaches rigged figures
  state.onBeforeCompile = bound.material.onBeforeCompile
  state.customProgramCacheKey = bound.material.customProgramCacheKey
  const mesh = new T.SkinnedMesh(bound.geometry, state)
  mesh.name = 'GuardianSurface'
  mesh.frustumCulled = true
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0.88, 0), 1.55)
  figure.add(mesh)
  figure.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  return { figure, material: state }
}
