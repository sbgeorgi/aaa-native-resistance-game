import * as T from 'three'

import { noise, rand, tau } from './world'

export type Scatter = { x: number; y: number; z: number; scale: number; yaw: number; light: number }

// Warped palm trunks and overlapping, folded fronds. Each grove is instanced.
export function palmGeometry(leaves: boolean) {
  const coords: number[] = [],
    uvs: number[] = [],
    colors: number[] = [],
    index: number[] = []
  const random = rand(2213)
  const vertex = (x: number, y: number, z: number, u: number, v: number, brightness: number) => {
    coords.push(x, y, z)
    uvs.push(u, v)
    colors.push(brightness, brightness, brightness)
  }
  if (!leaves) {
    for (let i = 0; i <= 15; i++) {
      const t = i / 15,
        r = 0.262 - t * 0.101 + (i === 0 ? 0.142 : 0) + (i > 13 ? 0.047 : 0) + random() * 0.018
      for (let j = 0; j <= 8; j++) {
        const a = (j * tau) / 8,
          id = coords.length / 3
        vertex(
          1.25 * t * t + r * Math.sin(a),
          8.25 * t - 0.26,
          r * Math.cos(a),
          j / 8,
          3 * t,
          0.69 + random() * 0.27,
        )
        if (i > 0 && j > 0) index.push(id - 10, id - 9, id - 1, id - 1, id - 9, id)
      }
    }
  } else {
    for (let j = 0; j < 18; j++) {
      const a = j * 2.399 + random() * 0.2,
        lift = 1.54 + j * 0.204,
        droop = 5.95 - j * 0.194
      const w = (j > 13 ? 2.35 : 3.58) + random() * 1.22,
        tone = 0.71 + 0.019 * j
      for (let i = 0; i <= 7; i++) {
        const t = i / 7,
          mid = t * w,
          y = 7.9 + lift * t - droop * t * t
        for (let k = -1; k <= 1; k++) {
          const side = k * w * 0.205 + Math.sin(t * 4.8) * 0.23,
            id = coords.length / 3
          vertex(
            1.25 + Math.sin(a) * mid + side * Math.cos(a),
            y - Math.abs(k) * 0.337 + Math.sin(j) * 0.11 * k,
            Math.cos(a) * mid - Math.sin(a) * side,
            (k + 1) * 0.5,
            t,
            tone * (0.64 + t * 0.46),
          )
          if (i > 0 && k > -1) index.push(id - 4, id - 1, id - 3, id - 3, id - 1, id)
        }
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

export function sprays(ratio: number) {
  const geometry = new T.BufferGeometry()
  const vertices: number[] = [],
    uv: number[] = [],
    index: number[] = [],
    colors: number[] = [],
    normals: number[] = []
  for (let j = 0; j < 2; j++) {
    const angle = j * Math.PI * 0.5
    for (const y of [0, 1])
      for (const x of [-0.5, 0.5]) {
        vertices.push(Math.cos(angle) * x * ratio, y, Math.sin(angle) * x * ratio)
        uv.push(x + 0.5, y)
        normals.push(Math.sin(angle) * 0.34, 0.88, -Math.cos(angle) * 0.34)
        const shade = 0.32 + 0.73 * y
        colors.push(shade, shade, shade)
      }
    const i = j * 4
    index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
  }
  geometry.setIndex(index)
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return geometry
}

export function wildStone() {
  const g = new T.DodecahedronGeometry(1, 0)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const s = 0.86 + noise(x * 11, z * 5 + y * 3) * 0.35
    p.setXYZ(i, 1.03 * x * s, y * 0.85 * s + 0.22, y * 0.15 + z * 0.69 * s)
  }
  g.computeVertexNormals()
  return g
}

export function grove(
  parent: T.Group,
  geometry: T.BufferGeometry,
  material: T.Material,
  points: Scatter[],
  shadows: boolean,
) {
  if (!points.length) return (_frustum: T.Frustum, _camera: T.Camera, _range: number) => {}
  const obj = new T.InstancedMesh(geometry, material, points.length)
  const transform = new T.Object3D(),
    color = new T.Color()
  points.forEach(({ x, y, z, scale, yaw, light }, i) => {
    transform.position.set(x, y, z)
    transform.rotation.y = yaw
    transform.scale.setScalar(scale)
    transform.updateMatrix()
    obj.setMatrixAt(i, transform.matrix)
    obj.setColorAt(i, color.setRGB(light * (0.921 + Math.abs(Math.sin(yaw)) * 0.1), light, light * 0.952))
  })
  obj.castShadow = shadows
  obj.receiveShadow = true
  parent.add(obj)
  // Retain the source transforms: rendering the full island in every grove
  // wastes most vertices, particularly on mobile and integrated graphics.
  const transforms = obj.instanceMatrix.array.slice(),
    colors = obj.instanceColor!.array.slice()
  const sphere = new T.Sphere()
  const bounds = geometry.boundingSphere ?? (geometry.computeBoundingSphere(), geometry.boundingSphere!)
  obj.frustumCulled = false
  return (frustum: T.Frustum, camera: T.Camera, range: number) => {
    if (!parent.visible) return
    let write = 0
    for (let j = 0; j < points.length; j++) {
      const p = points[j]
      sphere.center.set(p.x, p.y + bounds.center.y * p.scale, p.z).applyMatrix4(parent.matrixWorld)
      sphere.radius = (bounds.radius + Math.abs(bounds.center.x)) * p.scale + 0.3
      const d2 = camera.position.distanceToSquared(sphere.center)
      if (d2 > range * range || (d2 > 121 && !frustum.intersectsSphere(sphere))) continue
      for (let k = 0; k < 16; k++) obj.instanceMatrix.array[write * 16 + k] = transforms[j * 16 + k]
      for (let k = 0; k < 3; k++) obj.instanceColor!.array[write * 3 + k] = colors[j * 3 + k]
      write++
    }
    obj.count = write
    obj.instanceMatrix.clearUpdateRanges()
    obj.instanceMatrix.addUpdateRange(0, write * 16)
    obj.instanceColor!.clearUpdateRanges()
    obj.instanceColor!.addUpdateRange(0, write * 3)
    obj.visible = !!write
    obj.instanceMatrix.needsUpdate = obj.instanceColor!.needsUpdate = true
  }
}

export function canopy(map: T.Texture, clock: T.IUniform<number>, speed: number) {
  const material = new T.MeshLambertMaterial({ map, side: T.DoubleSide, alphaTest: 0.39, vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clock = clock
    shader.uniforms.strength = { value: speed }
    shader.vertexShader =
      'uniform float clock; uniform float strength;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      float sway = clock*1.45 + instanceMatrix[3].x + 1.3*instanceMatrix[3].z + position.z*1.08;
      transformed.x += sin(sway)*uv.y*strength;
      transformed.y += sin(sway*1.48)*uv.y*strength*.64;
    `,
      )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `
      #include <normal_fragment_begin>
      if(!gl_FrontFacing) normal = -normal;
    `,
    )
  }
  return material
}
