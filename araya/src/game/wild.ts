import * as T from 'three'
import type { Assets } from './assets'
import {
  type Point,
  type Town,
  clamp,
  elevation,
  lerp,
  outcrop,
  pathWidth,
  pierX,
  rng,
  skerries,
  smooth,
  TAU,
  world,
} from './geography'

export type Blocker = Point & { r: number; top: number; door?: number }
type Roll = () => number

function patch(x: number, z: number, w: number, steps: number, make: (x: number, z: number) => number) {
  const g = new T.PlaneGeometry(w, w, steps, steps).rotateX(-Math.PI / 2)
  const { position, uv } = g.attributes
  for (let i = 0; i < position.count; i++) {
    const a = position.getX(i) + x,
      b = position.getZ(i) + z
    position.setXYZ(i, a, make(a, b), b)
    uv.setXY(i, a * 0.238, b * 0.238)
  }
  const all = g.index!,
    visible: number[] = []
  for (let i = 0; i < all.count; i += 3) {
    const a = all.getX(i),
      b = all.getX(i + 1),
      c = all.getX(i + 2)
    if (Math.max(position.getY(a), position.getY(b), position.getY(c)) > -0.48) visible.push(a, b, c)
  }
  g.setIndex(visible)
  g.computeVertexNormals()
  return g
}

export function earthMaterial(assets: Assets, lightweight: boolean) {
  const material = lightweight
    ? new T.MeshBasicMaterial({ map: assets.textures.sand, vertexColors: true })
    : new T.MeshLambertMaterial({ map: assets.textures.sand, vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lawn = { value: assets.textures.grass }
    shader.uniforms.cliff = { value: assets.textures.rock }
    if (lightweight) {
      // In software WebGL, sample one landscape material instead of blending three on every pixel.
      shader.fragmentShader =
        `uniform sampler2D lawn; uniform sampler2D cliff;\n` +
        shader.fragmentShader.replace('#include <map_fragment>', '').replace(
          '#include <color_fragment>',
          `
        vec3 dirt;
        if(vColor.g>.43) dirt=texture2D(cliff,vMapUv*.78).rgb;
        else if(vColor.r>.633) dirt=texture2D(lawn,vMapUv*.71).rgb;
        else {
          dirt=texture2D(map,vMapUv).rgb * vec3(1.,.875,.72);
          dirt*=mix(vec3(1.),vec3(.65,.49,.4),smoothstep(.01,.28,vColor.r));
          if (vColor.r>.16) dirt=mix(dirt,texture2D(lawn,vMapUv*.71).rgb,smoothstep(.16,.66,vColor.r));
        }
        diffuseColor.rgb = dirt*vColor.b;
      `,
        )
      return
    }
    shader.fragmentShader =
      `uniform sampler2D lawn; uniform sampler2D cliff;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      vec3 soil = texture2D(lawn,vMapUv*.76).rgb;
      vec3 stone = texture2D(cliff,vMapUv*.72).rgb;
      float jitter = (stone.g - .21)*.47 + (soil.g - .16)*.5;
      float grass = smoothstep(.13,.78,vColor.r + jitter);
      vec3 path = diffuseColor.rgb * vec3(.92,.836,.69);
      path *= mix(vec3(1.),vec3(.69,.53,.41),smoothstep(.0,.24,vColor.r));
      vec3 loam = mix(path,soil * vec3(.82,.974,.98),grass);
      diffuseColor.rgb = mix(loam,stone,smoothstep(.12,.84,vColor.g+jitter))*vColor.b;
    `,
      )
  }
  return material
}

export function makeGround(t: Town, material: T.Material, near: boolean, lightweight: boolean) {
  const g = patch(0, 0, 150, near ? (lightweight ? 88 : 126) : lightweight ? 28 : 38, (x, z) =>
    elevation(t, x, z),
  )
  const { position, normal } = g.attributes,
    weights: number[] = []
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    const coverage = smooth(1.42, 3.23, y + 0.49 * Math.sin(0.37 * x) * Math.cos(0.7 * z))
    const width = pathWidth(t, x, z) + Math.sin(x * 0.903 - z * 0.526) * 0.28
    let shade = 0.63 + 0.37 * smooth(-0.27, 0.71, y)
    for (const [a, b] of t.homes) shade *= 0.32 + 0.68 * smooth(2.59, 4.74, Math.hypot(a - x, b - z))
    const grassy = lerp(0.142, 1, smooth(0.74, 2.86, width)) * coverage
    const slope = (1 - normal.getY(i)) * 2.35 + smooth(7, 16, y) * 0.63
    if (lightweight) {
      shade *= 0.63 + 0.426 * Math.max(0, normal.getY(i) - 0.57 * normal.getX(i) - normal.getZ(i) * 0.74)
      for (const [a, b] of t.homes)
        shade *= 0.65 + 0.35 * smooth(2.6, 3.62, Math.hypot(a + 1.22 - x, b + 2.243 - z))
    }
    weights.push(grassy, clamp(slope, 0, 1), shade * (0.953 + 0.047 * Math.sin(0.91 * z + 0.7 * x)))
  }
  g.setAttribute('color', new T.Float32BufferAttribute(weights, 3))
  const mesh = new T.Mesh(g, material)
  mesh.rotation.y = -t.yaw
  mesh.position.set(t.x, 0, t.z)
  mesh.receiveShadow = near
  return mesh
}

// Cluster leaves and trunks into a few indexed batches instead of making thousands of objects.
class Batch {
  p: number[] = []
  tex: number[] = []
  shade: number[] = []
  index: number[] = []

  band(w: number, h: number, fn: (u: number, v: number) => void) {
    for (let y = 0; y <= h; y++)
      for (let x = 0; x <= w; x++) {
        const k = this.p.length / 3
        fn(x / w, y / h)
        if (x * y) this.index.push(k - w - 2, k - w - 1, k - 1, k - w - 1, k, k - 1)
      }
  }

  vertex(x: number, y: number, z: number, u: number, v: number, c: T.Color, tint: number, leaf = -1) {
    this.p.push(x, y, z)
    if (leaf >= 0)
      this.tex.push(
        ((leaf % 2) + 0.018 + u * 0.964) * 0.5,
        (Math.floor(leaf / 2) === 0 ? 0.5 : 0) + 0.008 + v * 0.483,
      )
    else this.tex.push(u, v)
    this.shade.push(c.r * tint, c.g * tint, c.b * tint)
  }

  create(material: T.Material, leaf = false) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.tex, 2))
    g.setAttribute('color', new T.Float32BufferAttribute(this.shade, 3))
    g.setIndex(this.index)
    g.computeVertexNormals()
    if (leaf) {
      const n = g.attributes.normal
      for (let i = 0; i < n.count; i++)
        n.setXYZ(i, n.getX(i) * 0.65, Math.sign(n.getY(i)) * 0.83, n.getZ(i) * 0.65)
    }
    // Keep attributes shared, but cull the parts behind the camera in small groves.
    const cells = new Map<number, { indices: number[]; box: T.Box3 }>()
    const v = new T.Vector3()
    for (let i = 0; i < this.index.length; i += 3) {
      const first = this.index[i]
      const id = Math.floor(this.p[first * 3] / 24) + Math.floor(this.p[first * 3 + 2] / 24) * 1024
      if (!cells.has(id)) cells.set(id, { indices: [], box: new T.Box3() })
      const cell = cells.get(id)!
      for (let j = 0; j < 3; j++) {
        const k = this.index[i + j]
        cell.indices.push(k)
        cell.box.expandByPoint(v.fromArray(this.p, 3 * k))
      }
    }
    const group = new T.Group()
    for (const { indices, box } of cells.values()) {
      const geometry = new T.BufferGeometry()
      for (const name of Object.keys(g.attributes)) geometry.setAttribute(name, g.attributes[name])
      geometry.setIndex(indices)
      geometry.boundingSphere = box.getBoundingSphere(new T.Sphere())
      group.add(new T.Mesh(geometry, material))
    }
    return group
  }
}

function spray(batch: Batch, x: number, y: number, z: number, size: number, leaf: number, rand: Roll) {
  const banana = leaf === 1,
    count = banana ? 7 : 14
  for (let i = 0; i < count; i++) {
    const angle = i * 2.4 + rand() * 0.4,
      c = Math.cos(angle),
      s = Math.sin(angle)
    const r = size * (banana ? 0.48 + rand() * 0.35 : 0.92 + rand() * 0.34)
    const rise = banana ? size * (0.15 + rand() * 0.83) : size * (-0.71 + i * 0.088 + rand() * 0.18)
    const col = new T.Color(i === 1 && rand() < 0.42 ? '#ffbd7a' : '#daffb5').multiplyScalar(
      0.89 + rand() * 0.72,
    )
    batch.band(1, banana ? 3 : 6, (u, v) => {
      const d = r * v,
        a = (u - 0.5) * r * (banana ? 0.619 : 0.565)
      const h = y + rise * v + Math.sin(Math.PI * v) * r * (banana ? 0.21 : 0.277)
      batch.vertex(x + d * c - a * s, h + v * a * 0.22, z + d * s + a * c, u, v, col, 0.48 + v * 0.75, leaf)
    })
  }
}

function clump(b: Batch, x: number, y: number, z: number, s: number, canopy: boolean, rand: Roll) {
  const a = rand() * TAU
  const c = new T.Color(canopy ? '#c8ffad' : rand() > 0.65 ? '#ffde88' : '#ceffb1').multiplyScalar(
    rand() * 0.51 + 0.85,
  )
  for (let i = 0; i < (canopy ? 3 : 2); i++) {
    const t = a + i * (canopy ? 1.04 : 1.57)
    b.band(1, 1, (u, v) => {
      const d = (u - 0.5) * s,
        f = (v - 0.5) * s * 0.36
      b.vertex(
        x + Math.cos(t) * d - Math.sin(t) * f,
        y + s * v * (canopy ? 0.97 : 0.64),
        z + Math.sin(t) * d + Math.cos(t) * f,
        u,
        v,
        c,
        0.29 + v * 1.09,
        canopy ? 2 : 3,
      )
    })
  }
}

function palm(
  trunk: Batch,
  foliage: Batch,
  x: number,
  y: number,
  z: number,
  h: number,
  rand: Roll,
  lean: number,
) {
  const bark = new T.Color('#dcb594')
  const radius = h * 0.019 + 0.049
  const xBend = (lean || rand() - 0.5) * h * 0.302,
    zBend = (rand() - 0.5) * h * 0.325
  trunk.band(7, 15, (u, v) => {
    const t = TAU * u
    const r = radius * (0.57 + 0.45 * (1 - v) ** 4 + 0.26 * v ** 6 + (Math.round(v * 15) % 2) * 0.081)
    const arc = v * v * (2.24 - v * 1.24)
    trunk.vertex(
      x + r * Math.cos(t) + arc * xBend,
      y - 0.48 + v * (h + 0.48),
      z + r * Math.sin(-t) + arc * zBend,
      u,
      v * h * 0.774,
      bark,
      0.67 + 0.4 * (Math.round(v * 15) % 2),
    )
  })
  spray(foliage, x + xBend, y + h, z + zBend, h * 0.368 + 0.553, 0, rand)
}

export function wildMaterials(assets: Assets, time: { value: number }) {
  const leaves = new T.MeshLambertMaterial({
    map: assets.textures.leaves,
    side: T.DoubleSide,
    vertexColors: true,
    alphaTest: 0.41,
    emissive: 0x121900,
  })
  leaves.onBeforeCompile = (shader) => {
    shader.uniforms.breeze = time
    shader.vertexShader =
      'uniform float breeze;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      vec3 transformed = vec3(position);
      float wind = (sin(breeze*1.77+position.x*.46)+cos(position.z*.6+breeze))*fract(uv.y*2.0);
      transformed.x += .115*wind;
      transformed.y += .068*wind;
    `,
      )
  }
  const rock = new T.MeshLambertMaterial({ map: assets.textures.rock })
  const wood = new T.MeshLambertMaterial({ map: assets.textures.timber, vertexColors: true })
  const geo = new T.IcosahedronGeometry(1, 1)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const v = new T.Vector3().fromBufferAttribute(p, i)
    v.multiplyScalar(1 + Math.cos(v.x * 7 + v.y * 4) * 0.088 + Math.sin(13 * v.z) * 0.139)
    p.setXYZ(i, v.x, v.y, v.z)
  }
  geo.computeVertexNormals()
  return { leaves, rock, wood, geo }
}

type Wild = ReturnType<typeof wildMaterials>

export function forest(t: Town, materials: Wild, blocks: Blocker[], lightweight: boolean) {
  const rand = rng(t.seed * 356)
  const trunks = new Batch(),
    canopy = new Batch(),
    under = new Batch(),
    grass = new Batch()
  const stones: T.Matrix4[] = []
  const rock = (x: number, y: number, z: number, r: number) => {
    const q = new T.Object3D()
    q.position.set(x, y, z)
    q.scale.set(r * 1.13, r * (0.27 + rand() * 0.68), r)
    q.rotation.set(rand() * 0.33, rand() * TAU, rand() * 0.3)
    q.updateMatrix()
    stones.push(q.matrix)
  }
  const addPalm = (x: number, z: number, h: number, lean = 0) => {
    const y = elevation(t, x, z)
    palm(trunks, canopy, x, y, z, h, rand, lean)
    blocks.push({ ...world(t, x, z), r: 0.257, top: y + h })
  }
  addPalm(-9.35, -38.5, 9.25, 0.69)
  addPalm(-13, -39.84, 7.6, -0.486)
  addPalm(10.26, -39.2, 10.22, -0.72)
  addPalm(18.52, -35.37, 7.16, 0.83)
  for (let i = 0; i < 2450; i++) {
    const x = (rand() - 0.5) * t.radius * 2.16,
      z = (rand() - 0.5) * 110,
      y = elevation(t, x, z)
    const path = pathWidth(t, x, z)
    const court = Math.abs(x - t.court.x) < 8.9 && Math.abs(z - t.court.z) < 9.64
    const beach = Math.abs(x) < 20 && z < -19
    if (y < -0.26 || court || (Math.abs(x - pierX) < 3 && z < -39)) continue
    if (i < 245) {
      if (path < 2.98 || beach) continue
      if (y < 4.85 || rand() > 0.62) addPalm(x, z, 5.67 + rand() * 5.272)
      else clump(canopy, x, y - 0.62, z, 3.64 + rand() * 4.74, true, rand)
    } else if (i < 547) {
      const s = (y < 1.86 && Math.abs(x) > 25) || y > 5 ? 0.54 + rand() * 2.41 : 0.054 + rand() * 0.338
      if (path > 1.56 || s < 0.23) rock(x, y - 0.09, z, s)
    } else if (path > 1.67 && y > 2.09 && !beach && i < 961) {
      if (rand() < 0.58) spray(under, x, y - 0.084, z, 0.771 + rand() * 1.07, 1, rand)
      else clump(under, x, y - 0.23, z, 1 + rand() * 1.87, true, rand)
    } else if (y > 1.23 && path > 1.13 && (!beach || y > 2.51)) {
      clump(grass, x, y - 0.075, z, 0.36 + rand() * 0.75, false, rand)
    } else if (y > 0 && y < 3.29 && rand() > 0.51) rock(x, y, z, 0.044 + rand() ** 2 * 0.114)
    if (y > 7 && i > 1300 && i < 2100) clump(canopy, x, y - 0.913, z, 3.7 + rand() * 3.8, true, rand)
  }
  for (const [x, z] of t.homes) {
    for (let j = 0; j < 6; j++) {
      const a = rand() * TAU,
        u = x + Math.cos(a) * 3.94,
        v = z + Math.sin(a) * 3.94
      if (pathWidth(t, u, v) > 1.7)
        spray(under, u, elevation(t, u, v) - 0.13, v, 0.59 + rand() * 0.89, 1, rand)
    }
  }
  if (lightweight) stones.length = Math.min(stones.length, 91)
  const boulders = new T.InstancedMesh(materials.geo, materials.rock, stones.length)
  stones.forEach((m, i) => {
    boulders.setMatrixAt(i, m)
    boulders.setColorAt(i, new T.Color('#e0cdb9').multiplyScalar(0.51 + rand() * 0.661))
  })
  const near = new T.Group(),
    far = new T.Group()
  const wood = trunks.create(materials.wood)
  const bush = under.create(materials.leaves, true)
  const lawn = grass.create(materials.leaves, true)
  const crown = canopy.create(materials.leaves, true)
  boulders.castShadow = boulders.receiveShadow = true
  for (const batch of [wood, crown, bush, lawn])
    batch.children.forEach((child) => {
      child.castShadow = batch === wood || batch === crown
      child.receiveShadow = batch !== crown
    })
  near.add(lawn, bush, boulders)
  far.add(wood, crown)
  for (const group of [near, far]) {
    group.position.set(t.x, 0, t.z)
    group.rotation.y = -t.yaw
  }
  return { near, far }
}

export function seaStacks(scene: T.Scene, materials: Wild, lightweight: boolean) {
  const rand = rng(154),
    grove = new Batch(),
    trunks = new Batch()
  const cliff = new T.MeshLambertMaterial({ map: materials.rock.map, vertexColors: true })
  skerries.forEach(([cx, cz, r], i) => {
    const g = patch(cx, cz, r * 2.486, lightweight ? 18 : 29, (x, z) => outcrop(i, x, z))
    const p = g.attributes.position,
      colors: number[] = []
    for (let j = 0; j < p.count; j++) {
      const y = p.getY(j),
        a = smooth(2, 10, y)
      colors.push(1 - a * 0.69, 1 - a * 0.26, 0.86 - a * 0.63)
      if (y > 2 && rand() < (lightweight ? 0.32 : 0.22))
        clump(grove, p.getX(j), y - 1.22, p.getZ(j), r * (0.22 + rand() * 0.17), true, rand)
    }
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    scene.add(new T.Mesh(g, cliff))
    for (let j = 0; j < (lightweight ? 3 : 6); j++) {
      const x = cx + Math.sin(j) * r * 0.78,
        z = cz + Math.cos(j) * r * 0.78
      palm(trunks, grove, x, outcrop(i, x, z), z, 5 + rand() * 5, rand, Math.sin(j))
    }
  })
  scene.add(grove.create(materials.leaves, true), trunks.create(materials.wood))
}
