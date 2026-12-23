// Immediate-mode instancing for the temple's moving parts: every frame each thing puts itself again, nothing allocates.
// Also the few shapes they are carved and forged from.
import * as T from 'three'
import { glow } from './light'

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

/** A solid turned from (radius, height) pairs, bottom to top, faceted like cut stone; texture tiles of `tile` metres */
export function turned(profile: readonly (readonly [number, number])[], seg: number, tile = 2) {
  const lathe = new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), seg),
    g = lathe.toNonIndexed()
  lathe.dispose()
  g.computeVertexNormals()
  const p = g.getAttribute('position'),
    n = g.getAttribute('normal'),
    uv = g.getAttribute('uv'),
    round = (Math.PI * 2 * Math.max(...profile.map(([r]) => r))) / tile
  for (let i = 0; i < p.count; i++)
    if (Math.abs(n.getY(i)) > 0.7) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile)
    else uv.setXY(i, uv.getX(i) * round, p.getY(i) / tile)
  return g
}

/** A unit block with every edge cut, standing on the origin */
export const block = (tile = 2) => turned([[0, 0], [0.66, 0], [0.707, 0.07], [0.707, 0.9], [0.63, 1], [0, 1]], 4, tile).rotateY(Math.PI / 4)

/** For instanced blocks of any size: the stone keeps its scale (a texture tile is `tile` metres), however the block is stretched */
export function metric<M extends T.Material>(mat: M, tile = 2): M {
  const prior = mat.onBeforeCompile, key = mat.customProgramCacheKey()
  mat.onBeforeCompile = (shader, gl) => {
    prior.call(mat, shader, gl)
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_INSTANCING
  vec3 mq = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), mn = abs(normal);
  vec2 mv = (mn.y > .7 ? mq.xz : mn.x > mn.z ? mq.zy : mq.xy) / ${tile.toFixed(1)} + fract(instanceMatrix[3].xz * .37);
  #ifdef USE_MAP
    vMapUv = mv;
  #endif
  #ifdef USE_NORMALMAP
    vNormalMapUv = mv;
  #endif
  #ifdef USE_ROUGHNESSMAP
    vRoughnessMapUv = mv;
  #endif
#endif`)
  }
  mat.customProgramCacheKey = () => key + '|metric' + tile
  return mat
}

/** A unit disc (radius 1, height 1) with a cut rim; the whole texture lies flat on its face */
export function puck(seg: number) {
  const g = turned([[0, 0], [1, 0], [1, 0.6], [0.93, 1], [0, 1]], seg)
  const p = g.getAttribute('position'),
    uv = g.getAttribute('uv')
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.48 + 0.5, 0.5 - p.getZ(i) * 0.48)
  return g
}

/** A bevelled tablet (1 x 1, depth 1, face toward +z) showing one glyph of the four-by-four frieze sheet */
export function plaque(col: number, row: number) {
  const s = new T.Shape([new T.Vector2(-0.45, -0.45), new T.Vector2(0.45, -0.45), new T.Vector2(0.45, 0.45), new T.Vector2(-0.45, 0.45)])
  const g = new T.ExtrudeGeometry(s, { depth: 0.5, bevelThickness: 0.25, bevelSize: 0.05, bevelSegments: 1 }).translate(0, 0, 0.25)
  const p = g.getAttribute('position'),
    uv = g.getAttribute('uv')
  for (let i = 0; i < p.count; i++) uv.setXY(i, (col + p.getX(i) + 0.5) / 4, (3 - row + p.getY(i) + 0.5) / 4)
  return g
}

/** Soft camera-facing puffs: `put(x, y, z, 0, size, alpha, stretch, color)`; a stretch over 1 draws a tongue of flame.
 *  Additive for fire and light, normal for dust and spray. They shrink and thin out close to the lens. */
export function puffMaterial(additive: boolean) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
    vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vColor; varying float vA, vSeed, vTall;
      void main() {
        vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.);
        float near = smoothstep(1., 7., -mv.z);
        vTall = length(instanceMatrix[2].xyz);
        mv.xy += position.xy * length(instanceMatrix[0].xyz) * vec2(1., vTall) * mix(.5, 1., near);
        vA = length(instanceMatrix[1].xyz) * mix(.55, 1., near); vUv = uv; vColor = instanceColor;
        vSeed = fract(instanceMatrix[3].x * 7.31 + instanceMatrix[3].z * 3.77) * 6.28 + instanceMatrix[3].y * 5.;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; varying vec3 vColor; varying float vA, vSeed, vTall;
      void main() {
        vec2 p = (vUv - .5) * 2.;
        p += .16 * vec2(sin(p.y * 4.3 + vSeed), sin(p.x * 5.1 + vSeed * 1.7)) * (1. - abs(p));
        p.x *= 1. + max(p.y, 0.) * clamp(vTall - 1., 0., 1.) * 1.8;
        gl_FragColor = vec4(vColor, smoothstep(1., .1, length(p)) * vA);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

/** The soft body of a light ray: an open tube, brightest seen through its middle, with motes drifting along it */
export function rayMaterial() {
  return new T.ShaderMaterial({
    uniforms: { time: glow.uNow },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    vertexShader: /* glsl */ `varying vec3 vColor, vN, vE, vW; varying float vAlong;
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.), mv = viewMatrix * w;
        vN = mat3(viewMatrix) * mat3(instanceMatrix) * normal; vE = -mv.xyz; vW = w.xyz; vColor = instanceColor; vAlong = position.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `uniform float time; varying vec3 vColor, vN, vE, vW; varying float vAlong;
      void main() {
        float face = pow(abs(dot(normalize(vN), normalize(vE))), 2.5);
        float motes = .72 + .28 * sin(vW.x * 4.1 + vW.y * 3. - time * 4.) * sin(vW.z * 3.3 + time * 2.3);
        // a ray between the lens and the hero would wash out half the screen: it thins as it nears
        float near = mix(.12, 1., smoothstep(3., 10., length(vE)));
        gl_FragColor = vec4(vColor, face * motes * near * smoothstep(.5, .42, abs(vAlong)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}
