import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type BoundMesh = { geometry: T.BufferGeometry; material: T.MeshStandardMaterial }
const rigs = new WeakMap<T.Group, BoundMesh>()

// Preserve the authored rigid joints but submit the entire animated figure in one draw.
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
    if (node instanceof T.Mesh && !cached) {
      material = node.material as T.MeshStandardMaterial
      const geometry = node.geometry.clone()
      geometry.applyMatrix4(node.matrixWorld)
      const vertices = geometry.attributes.position.count
      const indices = new Uint16Array(vertices * 4),
        weights = new Float32Array(vertices * 4)
      for (let v = 0; v < vertices; v++) {
        indices[v * 4] = id
        weights[v * 4] = 1
      }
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
  state.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <skinbase_vertex>', 'mat4 boneMatX = getBoneMatrix(skinIndex.x);')
      .replace(
        '#include <skinnormal_vertex>',
        'mat4 rigidBone = bindMatrixInverse * boneMatX * bindMatrix; objectNormal = (rigidBone * vec4(objectNormal, 0.0)).xyz;',
      )
      .replace('#include <skinning_vertex>', 'transformed = (rigidBone * vec4(transformed, 1.0)).xyz;')
  }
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
