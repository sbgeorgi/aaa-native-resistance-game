// Immediate-mode instancing for the temple's moving parts: every frame each thing puts itself again, nothing allocates.
import * as T from 'three'

const o = new T.Object3D()
o.rotation.order = 'YXZ' // yaw, then tilt, then roll about its own facing
const tint = new T.Color()
const m = new T.Matrix4()

export class Pool {
  readonly mesh: T.InstancedMesh
  private n = 0
  private culled = false
  /** `base` sits inside the instance: a GLB part's de-quantising matrix */
  constructor(parent: T.Object3D, geometry: T.BufferGeometry, material: T.Material, private cap: number, private base?: T.Matrix4) {
    const mesh = (this.mesh = new T.InstancedMesh(geometry, material, cap))
    mesh.setColorAt(0, tint.set(0xffffff)) // every program compiles with instance colour from the first frame
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled = false // instances are spread over the whole temple
    mesh.count = 0
    parent.add(mesh)
  }
  /** For a pool whose instances stay close together: the camera may then skip it whole */
  cull() {
    this.mesh.frustumCulled = this.culled = true
    return this
  }
  /** Places one instance, or an already built matrix */
  put(x: number, y: number, z: number, ry = 0, sx = 1, sy = sx, sz = sx, color = 0xffffff, rx = 0, rz = 0, gain = 1) {
    o.position.set(x, y, z)
    o.rotation.set(rx, ry, rz)
    o.scale.set(sx, sy, sz)
    o.updateMatrix()
    this.raw(o.matrix, color, gain)
  }
  raw(matrix: T.Matrix4, color = 0xffffff, gain = 1) {
    if (this.n >= this.cap) return
    this.mesh.setMatrixAt(this.n, this.base ? m.multiplyMatrices(matrix, this.base) : matrix)
    this.mesh.setColorAt(this.n++, tint.set(color).multiplyScalar(gain))
  }
  end() {
    this.mesh.count = this.n
    this.mesh.visible = this.n > 0
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.instanceColor!.needsUpdate = true
    if (this.culled && this.n) this.mesh.computeBoundingSphere()
    this.n = 0
  }
}

/** Soft camera-facing puffs: `put(x, y, z, 0, size, alpha, 1, color)`. Additive for fire and light, normal for dust and spray. */
export function puffMaterial(additive: boolean) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
    vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vColor; varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.);
        mv.xy += position.xy * length(instanceMatrix[0].xyz);
        vA = length(instanceMatrix[1].xyz); vUv = uv; vColor = instanceColor;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vColor; varying float vA;
      void main() {
        gl_FragColor = vec4(vColor, smoothstep(1., .1, length(vUv - .5) * 2.) * vA);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}
