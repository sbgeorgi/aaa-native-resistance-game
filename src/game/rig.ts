import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type BoundMesh = { geometry: T.BufferGeometry; material: T.MeshStandardMaterial }
const rigs = new WeakMap<T.Group, BoundMesh>()

// Keep authored pivots and add soft elbow and knee bends while retaining one draw per figure.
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
      joint.position.copy(node.worldToLocal(end.getWorldPosition(new T.Vector3()))).multiplyScalar(.51)
      bone.add(joint)
      jointId = bones.push(joint) - 1
    }
    if (node instanceof T.Mesh && !cached) {
      material = node.material as T.MeshStandardMaterial
      const geometry = node.geometry.clone(), positions = geometry.attributes.position
      const indices = new Uint16Array(positions.count * 4), weights = new Float32Array(positions.count * 4)
      const q = new T.Vector3()
      for (let v = 0; v < positions.count; v++) {
        const along = joint && joint.position.lengthSq() > .0001 ? q.fromBufferAttribute(positions, v).dot(joint.position) / joint.position.lengthSq() : 0
        const bend = T.MathUtils.smoothstep(along, .79, 1.36)
        indices[v * 4] = id; indices[v * 4 + 1] = jointId
        weights[v * 4] = 1 - bend; weights[v * 4 + 1] = bend
      }
      geometry.applyMatrix4(node.matrixWorld)
      geometry.setAttribute('skinIndex', new T.BufferAttribute(indices, 4))
      geometry.setAttribute('skinWeight', new T.BufferAttribute(weights, 4))
      parts.push(geometry)
    }
    node.children.forEach((child) => bind(child, bone))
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
  const mesh = new T.SkinnedMesh(bound.geometry, state)
  mesh.name = 'GuardianSurface'
  mesh.frustumCulled = true
  mesh.receiveShadow = true
  mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0.86, 0), 1.47)
  figure.add(mesh)
  figure.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(bones))
  return { figure, material: state }
}
