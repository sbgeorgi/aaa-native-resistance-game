import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Assets } from './assets'
import { Island } from './land'
import { beach, clamp, distance, noise, rand, tau, towns, world, type Point } from './world'

type Scatter = { x: number; y: number; z: number; scale: number; yaw: number; light: number }

// Warped palm trunks and overlapping, folded fronds. Each grove is instanced.
function palmGeometry(leaves: boolean) {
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

function sprays(ratio: number) {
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

function wildStone() {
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

function grove(
  parent: T.Group,
  geometry: T.BufferGeometry,
  material: T.Material,
  points: Scatter[],
  shadows: boolean,
) {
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
      if (d2 > range * range || (d2 > 264 && !frustum.intersectsSphere(sphere))) continue
      for (let k = 0; k < 16; k++) obj.instanceMatrix.array[write * 16 + k] = transforms[j * 16 + k]
      for (let k = 0; k < 3; k++) obj.instanceColor!.array[write * 3 + k] = colors[j * 3 + k]
      write++
    }
    obj.count = write
    obj.instanceMatrix.needsUpdate = obj.instanceColor!.needsUpdate = true
  }
}

function canopy(map: T.Texture, clock: T.IUniform<number>, speed: number) {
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

export function populate(
  scene: T.Scene,
  lands: Island[],
  { textures, models, craft, legacy, house, compact }: Assets,
  clock: T.IUniform<number>,
) {
  const trunk = palmGeometry(false),
    fronds = palmGeometry(true),
    boulder = wildStone()
  const bark = compact
    ? new T.MeshLambertMaterial({ map: textures.bark, color: 0xd6c6a5, vertexColors: true })
    : new T.MeshStandardMaterial({
        map: textures.bark,
        normalMap: textures.barkNormal,
        normalScale: new T.Vector2(0.45, 0.45),
        roughness: 0.88,
        vertexColors: true,
      })
  const leaves = canopy(textures.frond, clock, 0.17)
  const plates = [1.2, 1.22, 1.47, 1.12].map(sprays)
  const plants = [textures.tree, textures.banana, textures.fern, textures.grassTuft].map((m, i) =>
    canopy(m, clock, [0.023, 0.031, 0.046, 0.082][i]),
  )
  const rock = new T.MeshLambertMaterial({ map: textures.rock, color: 0xc4bda8 })
  const blocks = lands.map((land, i) => {
    const loc = towns[i]
    const group = new T.Group(),
      close = new T.Group(),
      village = new T.Group(),
      groveGroup = new T.Group()
    const rng = rand(8900 + i * 12)
    const between = (a: number, b: number) => a + (b - a) * rng()
    const palms: Scatter[] = [],
      stones: Scatter[] = [],
      foliage: Scatter[][] = [[], [], [], []]
    scene.add(group)
    group.position.set(loc.x, 0, loc.z)
    group.rotation.y = -loc.angle
    group.add(close, village, groveGroup)
    for (const { kind, u, v, h, scale, yaw } of land.structures) {
      const object = (
        kind === 'bohio' ? (i > 2 && v < -15 ? legacy.getObjectByName('bohio')! : house) : models[kind]
      ).clone()
      object.position.set(u, h, v)
      object.scale.setScalar(scale)
      object.rotation.y = yaw
      village.add(object)
    }
    const cache = craft.getObjectByName('CampCache')!.clone()
    cache.position.set(loc.fire[0] - 2.5, land.bare(loc.fire[0] - 2.5, loc.fire[1] + 1.8), loc.fire[1] + 1.8)
    village.add(cache)
    for (const [name, x, z] of [
      ['pots', 45, 4],
      ['weaver', 35, -9],
      ['pennant', 60, loc.dock + 4],
      ['pots', 31, 15],
    ] as const) {
      const thing = legacy.getObjectByName(name)!.clone()
      thing.position.set(x, land.bare(x, z), z)
      village.add(thing)
    }
    // Rigid architecture shares a handful of GPU batches per island, not a draw per hut component.
    village.updateWorldMatrix(true, true)
    const inverse = village.matrixWorld.clone().invert()
    const batches = new Map<T.Material, T.BufferGeometry[]>()
    village.traverse((o) => {
      if (!(o instanceof T.Mesh) || Array.isArray(o.material)) return
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
      geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld))
      if (!batches.has(o.material)) batches.set(o.material, [])
      batches.get(o.material)!.push(geo)
    })
    if (batches.size) {
      village.clear()
      batches.forEach((geos, mat) => {
        const merged = mergeGeometries(geos)
        if (merged) {
          const mesh = new T.Mesh(merged, mat)
          mesh.castShadow = mesh.receiveShadow = true
          village.add(mesh)
        }
        geos.forEach((g) => g.dispose())
      })
    }
    const tree = (u: number, v: number, scale: number, yaw: number) => {
      const h = land.bare(u, v)
      palms.push({ x: u, y: h - 0.045, z: v, scale, yaw, light: between(0.84, 1.31) })
      land.contact(u, v, 2.42 * scale, 0.44)
      land.wall(u, v, 0.276 * scale)
      for (let k = 0; k < 5; k++) {
        const x = u + between(-1, 1),
          z = v + between(-1, 1)
        foliage[2 + (k % 2)].push({
          x,
          z,
          y: land.bare(x, z) - 0.056,
          scale: between(0.42, 1.01),
          light: between(0.81, 1.22),
          yaw: between(0, tau),
        })
      }
    }
    if (i === 0) {
      tree(49.6, 16.8, 1.23, 2.12)
      tree(60.5, 20.6, 1.49, 0.22)
      tree(47.7, 4, 1.04, 1.32)
      tree(57.7, -18.6, 1.08, -1.86)
      tree(55.7, -21.23, 0.78, 0.32)
      tree(50, -8, 0.86, 3.1)
    }
    for (let j = 0; j < 108; j++) {
      const a = rng() * tau,
        d = between(35, 65),
        x = Math.cos(a) * d,
        z = Math.sin(a) * d
      if (
        land.bare(x, z) < 0.6 ||
        land.bare(x, z) > 8 ||
        !land.open(x, z, 1.47) ||
        (i === 0 && x > 46 && z > 12) ||
        palms.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 8)
      )
        continue
      tree(x, z, between(0.66, 1.34), rng() * tau)
    }
    for (let j = 0; j < 1080; j++) {
      const x = between(-69, 69),
        z = between(-69, 69),
        h = land.bare(x, z)
      if (h < 1.46 || !land.open(x, z, 2.13) || (x > 19 && Math.abs(z) < 34)) continue
      const s = between(3.4, 9.32)
      foliage[0].push({ x, y: h - s * 0.181, z, yaw: between(0, tau), light: between(0.57, 1.05), scale: s })
      land.contact(x, z, s * 0.636, 0.47)
      if (h < 6 && s > 6) land.wall(x, z, 0.175)
    }
    for (let j = 0; j < 3150; j++) {
      const x = between(-68, 68),
        z = between(-68, 68),
        h = land.bare(x, z)
      if (h < 0.83 || h > 12 || !land.open(x, z, 0.32)) continue
      const d = beach(i, x, z),
        r = rng()
      if (d < 8.9 + r * 2 && r > 0.09) continue
      const type = r > 0.81 ? 1 : r > 0.49 ? 2 : 3
      const scale =
        between(0.53, 1.41) * [1, 1.62, 0.99, 0.57][type] * (x > 48 && Math.abs(z) < 29 ? 0.49 : 1)
      foliage[type].push({ x, y: h - 0.082, z, yaw: between(0, tau), light: between(0.76, 1.36), scale })
      if (type !== 3) land.contact(x, z, scale * 1.24, 0.45)
    }
    for (let j = 0; j < 310; j++) {
      const a = between(0, tau),
        d = between(33, 71),
        x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        h = land.bare(x, z)
      let scale = rng() ** 2 * 3.52 + 0.13
      if (x > 27 && Math.abs(z) < 27) scale *= 0.15
      if (h < -0.86 || !land.open(x, z, scale * 0.88)) continue
      stones.push({ x, z, y: h - 0.176 * scale, scale, yaw: between(0, tau), light: between(0.8, 1.13) })
      if (scale > 1.01) land.wall(x, z, scale * 0.764)
      land.contact(x, z, scale * 1.9, 0.65)
    }
    for (let j = 0; j < 385; j++) {
      const x = between(51, 68),
        z = between(-29, 29),
        h = land.bare(x, z)
      if (h < -0.18 || h > 3) continue
      stones.push({
        x,
        z,
        y: h - 0.019,
        scale: between(0.024, 0.136),
        yaw: between(0, tau),
        light: between(0.36, 1.45),
      })
    }
    const groves = [
      grove(groveGroup, trunk, bark, palms, true),
      grove(groveGroup, fronds, leaves, palms, true),
      grove(groveGroup, boulder, rock, stones, true),
      ...foliage.map((items, j) => grove(j === 0 ? group : close, plates[j], plants[j], items, j <= 1)),
    ]
    const ground = land.ground(textures)
    group.add(ground.mesh)
    group.updateMatrixWorld()
    return { group, close, village, groveGroup, groves, ground }
  })
  const frustum = new T.Frustum(),
    projected = new T.Matrix4()
  const qualityRanges = [242, 242, 105, 353, 82, 69, 62],
    lowRanges = [122, 122, 54, 242, 51, 36, 32]
  let lastCull = -1
  return (p: Point, low: boolean, cam: T.Camera) => {
    if (clock.value - lastCull < 0.075) return
    lastCull = clock.value
    frustum.setFromProjectionMatrix(projected.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
    blocks.forEach(({ group, close, village, groveGroup, groves, ground }, i) => {
      const d = distance(towns[i], p)
      group.visible = d < 354
      village.visible = d < (low ? 122 : 210)
      groveGroup.visible = d < (low ? 137 : 265)
      close.visible = d < (low ? 100 : 134)
      if (!group.visible) return
      ground.setDetail(d > 145 ? 2 : d > 92 || low ? 1 : 0)
      groves.forEach((update, j) => update(frustum, cam, (low ? lowRanges : qualityRanges)[j]))
    })
  }
}

export function avoidCamera(land: Island, focus: T.Vector3, cam: T.Vector3) {
  let factor = 1
  for (const building of land.structures) {
    if (building.kind !== 'bohio' && building.kind !== 'stall') continue
    const p = world(land.site, building.u, building.v)
    const r = (building.kind === 'bohio' ? 3.96 : 1.84) * building.scale
    const inside = distance(focus, p) < r
    if (inside) factor = Math.min(0.096, factor)
    else if (distance(cam, p) < r) factor = Math.min(factor, clamp((distance(focus, p) - r) / 4, 0.12, 1))
  }
  cam.lerp(focus, 1 - factor)
  cam.y = Math.max(0.4, cam.y, land.floor(cam) + 0.34)
  return factor
}
