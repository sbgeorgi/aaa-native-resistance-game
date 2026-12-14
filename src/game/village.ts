import * as T from 'three'
import type { Assets } from './assets'
import {
  bare,
  digSite,
  dist,
  ground,
  noise,
  outpost,
  place,
  rand,
  road,
  tau,
  temple,
  type Point,
  type Site,
} from './world'
import { canopy, grove, palmGeometry, sprays, type Scatter } from './foliage'
import { nativeGrove } from './flora-runtime'
import { campfire, market } from './places'
import type { Barrier } from './simulation'

export function install(
  parent: T.Object3D,
  source: T.Object3D,
  p: Point,
  y: number,
  rotation = 0,
  scale = 1,
) {
  const o = source.clone()
  o.position.set(p.x, y, p.z)
  o.rotation.y = rotation
  o.scale.setScalar(scale)
  parent.add(o)
  return o
}
export function texturedBlock(
  parent: T.Object3D,
  mat: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  scale = 3.6,
) {
  const g = new T.BoxGeometry(w, h, d),
    uv = g.attributes.uv
  for (let k = 0; k < uv.count; k++) {
    const side = Math.floor(k / 8)
    uv.setXY(k, (uv.getX(k) * (side === 0 ? d : w)) / scale, (uv.getY(k) * (side === 1 ? d : h)) / scale)
  }
  const obj = new T.Mesh(g, mat)
  obj.position.set(x, y, z)
  obj.receiveShadow = obj.castShadow = true
  parent.add(obj)
  return obj
}
export function cliffShape(low = false) {
  const shape = new T.IcosahedronGeometry(1, low ? 0 : 2),
    pos = shape.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      d = 0.83 + noise(x * 4 + z, y * 4 + z) * 0.31
    pos.setXYZ(i, x * d, y * d * 0.77 + 0.19, (z * 0.87 + 0.13 * y) * d)
  }
  shape.computeVertexNormals()
  const uv = shape.attributes.uv
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, (pos.getX(i) + pos.getZ(i) * 0.36) * 0.6, (pos.getY(i) + pos.getZ(i) * 0.76) * 0.67)
  return shape
}
// Batch duplicate glTF primitives by shared geometry. Matrices keep their authored local pivots.
export function batch(group: T.Group) {
  const cullers: ((camera: T.Camera, frustum: T.Frustum, reduced: boolean) => void)[] = []
  const bins = new Map<T.BufferGeometry, { origin: T.Mesh; all: T.Mesh[] }>()
  group.updateMatrixWorld(true)
  group.traverse((o) => {
    if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || o.children.length) return
    const a = bins.get(o.geometry) || { origin: o, all: [] as T.Mesh[] }
    if (o.material === a.origin.material) a.all.push(o)
    bins.set(o.geometry, a)
  })
  const inverse = group.matrixWorld.clone().invert()
  for (const [g, { origin, all }] of bins) {
    if (all.length < 2) continue
    const mesh = new T.InstancedMesh(g, origin.material, all.length)
    mesh.castShadow = origin.castShadow
    mesh.receiveShadow = true
    all.forEach((o, k) => {
      mesh.setMatrixAt(k, new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld))
      o.removeFromParent()
    })
    group.add(mesh)
    if (!g.boundingSphere) g.computeBoundingSphere()
    const transforms = mesh.instanceMatrix.array.slice()
    const box = new T.Matrix4(),
      size = g.boundingSphere!,
      visible = all.map((_, i) => size.clone().applyMatrix4(box.fromArray(transforms, i * 16)))
    const tiny = size.radius < 1.6
    mesh.frustumCulled = false
    cullers.push((cam, frustum, low) => {
      const maxDist = tiny ? (low ? 21 : 50) : low ? 61 : 115
      let count = 0
      for (let k = 0; k < visible.length; k++) {
        const b = visible[k],
          d = cam.position.distanceToSquared(b.center)
        if (d > maxDist * maxDist || (d > 90 && !frustum.intersectsSphere(b))) continue
        for (let n = 0; n < 16; n++) mesh.instanceMatrix.array[count * 16 + n] = transforms[k * 16 + n]
        count++
      }
      mesh.count = count
      mesh.visible = !!count
      mesh.instanceMatrix.needsUpdate = true
    })
  }
  return (cam: T.Camera, frustum: T.Frustum, low: boolean) => cullers.forEach((f) => f(cam, frustum, low))
}
export function landscape(scene: T.Scene, a: Site, assets: Assets, clock: T.IUniform<number>, fast: boolean, wind: T.IUniform<number>, clearing?: Point) {
  const { textures: tx, models: m, legacy } = assets,
    i = a.id,
    main = i < 8,
    capital = i === 0,
    volcano = i === 6,
    fort = i === 7
  const parent = new T.Group(),
    town = new T.Group(),
    hill = new T.Group(),
    woods = new T.Group(),
    village = new T.Group()
  parent.add(town, hill, woods)
  town.add(village)
  scene.add(parent)
  const kit = (n: string) => m.sovereign.getObjectByName(n)!,
    old = (n: string) => legacy.getObjectByName(n)!,
    rng = rand(3641 + i * 63),
    range = (x: number, y: number) => x + (y - x) * rng()
  const barriers: Barrier[] = [],
    palms: Scatter[] = [],
    boulders: Scatter[] = [],
    leaves: Scatter[][] = [[], [], [], []]
  const stone = new T.MeshStandardMaterial({
    map: tx.limestone,
    normalMap: tx['limestone-normal'],
    roughnessMap: tx['limestone-rough'],
    normalScale: new T.Vector2(1.05, 1.05),
    roughness: 0.96,
    envMapIntensity: 0.85,
  })
  const mark = (p: Point, r: number, h: number) => barriers.push({ ...p, r, h: h + ground(p, a) })
  const busy = (p: Point, r: number) =>
    barriers.some(
      (o) => Math.abs(p.x - o.x) < o.r + r && Math.abs(p.z - o.z) < o.r + r && dist(p, o) < o.r + r,
    )
  const put = (src: T.Object3D, u: number, v: number, rot = 0, size = 1, dy = 0, par: T.Group = village) => {
    const p = place(i, u, v)
    return install(par, src, p, bare(p, a) + dy, rot, size)
  }
  const palm = (u: number, v: number, size: number, yaw: number) => {
    const p = place(i, u, v)
    const y = bare(p, a)
    if (y < 0.18) return
    palms.push({ ...p, y, scale: size, yaw, light: range(0.79, 1.27) })
    mark(p, 0.19 * size, 6.4 * size)
  }
  const addPlant = (k: number, p: Point, y: number, scale: number) =>
    leaves[k].push({ ...p, y, yaw: rng() * tau, scale, light: range(0.74, 1.22) })
  const home = (u: number, v: number, rot: number, s = 1, small = false) => {
    const p = place(i, u, v)
    if (bare(p, a) < 0.58 || busy(p, s * 3.34) || dist(p, digSite(i)) < 6) return false
    mark(p, s * 3.04, 5.35 * s)
    if (fort) {
      const h = range(5.3, 9.5),
        y = bare(p, a)
      texturedBlock(village, stone, p.x, y + h * 0.5 - 1.4, p.z, s * 6, h, s * 6)
      texturedBlock(village, stone, p.x, y + h - 1.45, p.z, s * 6.71, 0.58, s * 6.71)
    } else {
      put(small ? m.bohio : assets.house, u, v, rot, s, small ? -0.18 : -0.03)
      if (!small) {
        put(old('pots'), u + Math.sin(rot) * 3.61, v + Math.cos(rot) * 3.61, rng() * tau, 0.83)
        if (rng() < 0.48) put(kit('Vessel'), u + 2.81, v + 2.4, rot, range(0.65, 1.2))
      }
      if (Math.abs(u) > 28) put(m.column, u, v + 1, 0, 0.56, -2.3)
    }
    return true
  }
  if (main) {
    const t = temple(i),
      h = bare(t, a)
    install(hill, m.temple, t, h, Math.PI, 1)
    mark(t, 1.22, 6)
    for (const dx of [-1, 1])
      for (const dz of [-1, 1]) mark({ x: t.x + 2.82 * dx, z: t.z + 2.8 * dz }, 0.56, 6)
    const door = digSite(i)
    const dh = bare(door, a)
    install(hill, kit('Lintel'), door, dh - 0.22, Math.PI, 0.91)
    const glyph = install(hill, kit('SunRelief'), door, dh + 4.94, Math.PI, 0.96)
    glyph.position.z -= 0.91
    for (const s of [-1, 1]) {
      const p = { x: door.x + 2.32 * s, z: door.z }
      mark(p, 0.76, 6)
      for (const v of [-3, -9]) {
        const q = { x: door.x + s * 3.83, z: door.z + v }
        install(hill, kit('WatchStone'), q, bare(q, a) - 0.28, Math.PI, 0.81)
        mark(q, 0.53, 3.5)
      }
    }
    for (let k = 0; k < 9; k++) {
      const x = t.x + 10.6 * Math.cos((k / 8) * Math.PI),
        z = t.z + 10.6 * Math.sin((k / 8) * Math.PI)
      install(hill, m.column, { x, z }, h - 0.17, (-k / 8) * Math.PI, 0.95)
      mark({ x, z }, 0.59, 4)
    }
    install(village, m.pier, place(i, 0, 2.44), 0, Math.PI / 2, 1)
    const f = campfire(i)
    install(village, m.fire, f, bare(f, a), 0, 1)
    mark(f, 0.55, 1.04)
    const shop = market(i)
    install(village, m.stall, shop, bare(shop, a), -0.48)
    mark(shop, 1.11, 2.1)
    if (!volcano) {
      const arr = [
        [-9.75, 36.5, 1.56, 1.08],
        [10.65, 37, -1.64, 1.09],
        [-12.7, 17.3, 0.98, 1.08],
        [14.5, 16.1, -0.86, 0.86],
        [-13.2, 47.3, 1.7, 0.93],
        [11.89, 49, -1.9, 1.13],
        [-25, 33, 2.28, 1.22],
        [22, 33, 3.42, 0.93],
        [-26, 18, 0.12, 1.1],
        [27.54, 15, 0.24, 0.96],
      ]
      arr.forEach(([x, z, yaw, scale], k) => home(x, z, yaw, scale, k === 3 || k === 4))
      let remaining = capital ? 28 : fort ? 19 : 7
      for (let n = 0; n < 160 && remaining > 0; n++) {
        const s = n % 2 === 0 ? -1 : 1,
          u = s * (17 + (Math.floor(n / 2) % 5) * 10 + range(-2, 2)),
          v = 37 + (Math.floor(n / 10) % 6) * 9 + range(-0.6, 1.4)
        if (home(u, v, s * (Math.PI / 2 + range(-0.33, 0.38)), range(0.79, 1.15), true)) remaining--
      }
      put(old('weaver'), -9, 24, 1.67, 1.06)
      put(old('pots'), -5.43, 28, 0.41)
      put(m.stall, -17, 24, 0.33, 1.1)
      put(kit('Vessel'), 6.33, 23.51, -0.41, 0.72)
      for (const [u, v, scale, rot] of [
        [-4.73, 38, 1.43, 2.66],
        [5.56, 35.8, 1.12, -2.93],
        [8.77, 18.9, 1.32, -0.28],
        [-8.45, 15, 1.12, 2.5],
        [-11.58, 7.4, 1.51, 1.15],
        [15, 7, 1.35, 0.74],
        [-5.6, 49, 1, 2.7],
        [8.41, 48.8, 1.4, 2],
      ])
        palm(u, v, scale, rot)
      for (const [u, v] of [
        [-3.15, 5.3],
        [3.11, 5.3],
        [-7.2, 39.3],
        [6.2, 41],
        [-18, 18],
        [23, 24],
      ])
        put(kit('Banner'), u, v, Math.sign(u) * 0.7, 1.34)
      for (let s = -1; s <= 1; s += 2) {
        put(m.canoe, s * 12, -3, 0.61 * s, 1, -bare(place(i, s * 12, -3), a))
        put(m.stall, s * 31, 24, 0.6 * s, 1.1)
      }
    }
    if (fort) {
      for (const k of [-1, 1]) {
        for (let n = 0; n < 7; n++) {
          const p = place(i, k * (10 + 10 * n), 58),
            h = bare(p, a)
          texturedBlock(town, stone, p.x, h + 2, p.z, 9.88, 10, 4.2)
          mark(p, 4, 7)
        }
        for (const u of [9, 36, 71]) {
          const p = place(i, k * u, 58),
            h = bare(p, a)
          texturedBlock(town, stone, p.x, h + 4, p.z, 8, 18, 8)
          texturedBlock(town, stone, p.x, h + 12.6, p.z, 9, 0.82, 9)
          for (let v = -4; v < 4; v += 2.2)
            texturedBlock(town, stone, p.x + v, h + 13.41, p.z - 3.9, 0.92, 1.1, 1.01)
        }
      }
    }
    if (i < 6) {
      for (let k = 0; k < 2; k++) {
        const p = outpost(i, k)
        install(hill, m.stall, p, bare(p, a), 0.56, 1.4)
        install(hill, old('pennant'), p, bare(p, a), 0, 2.16)
        const q = { x: p.x + 4, z: p.z - 2 }
        install(hill, m.bohio, q, bare(q, a) - 0.5, 0.35, 0.86)
      }
    }
  }
  if (i === 8 || i === 9 || i === 19 || i === 24) {
    let top = { x: a.x, z: a.z }
    for (let k = 0; k < 400; k++) {
      const test = { x: a.x + range(-a.rx * 0.68, a.rx * 0.68), z: a.z + range(-a.rz * 0.68, a.rz * 0.68) }
      if (bare(test, a) > bare(top, a)) top = test
    }
    const h = bare(top, a)
    install(hill, m.temple, top, h - 1.5, 0.6, 1.36)
  }
  if (i < 26) {
    for (let k = 0; k < (volcano ? 75 : main ? 547 : 63); k++) {
      const theta = rng() * tau,
        rr = range(0.72, 1.013),
        u = Math.sin(theta) * a.rx * rr,
        v = a.rz + Math.cos(theta) * a.rz * rr,
        p = place(i, u, v)
      if (
        busy(p, 1.87) ||
        Math.abs(u) < 6 ||
        (main && v < 60 && Math.abs(u) < 22) ||
        road(a, u, v - a.rz) < 3 ||
        bare(p, a) > 24
      )
        continue
      palm(u, v, range(0.58, 1.42), tau * rng())
    }
    for (let k = 0; k < (main ? 11400 : 1300); k++) {
      const x = range(-a.rx * 1.12, a.rx * 1.12),
        z = range(-a.rz * 1.12, a.rz * 1.12),
        p = { x: a.x + x, z: a.z + z },
        h = bare(p, a),
        v = z + a.rz
      if (
        h < 1.44 ||
        (v < 50 && Math.abs(x) < 42) ||
        (main && road(a, x, z) < 5) ||
        (main && dist(p, temple(i)) < 14) ||
        (volcano && h > 50) ||
        busy(p, 0.86)
      )
        continue
      let size = range(3.7, 11.6) * (i === 2 ? 1.36 : 1)
      if (v < 75) size *= 0.78
      addPlant(0, p, h - size * 0.161, size)
    }
    for (let k = 0; k < (main ? 8300 : 1100); k++) {
      const local = k < 3700 && main,
        x = range(-1, 1) * (local ? 64 : a.rx),
        z = local ? range(6, 84) - a.rz : range(-a.rz, a.rz),
        p = { x: a.x + x, z: a.z + z },
        h = bare(p, a)
      if (
        h < 1.17 ||
        (main && road(a, x, z) < 1.1 + rng() * 1.56) ||
        (volcano && h > 50) ||
        (main && dist(p, temple(i)) < 10) ||
        busy(p, 0.21)
      )
        continue
      const type = rng() < 0.34 ? 2 : rng() > 0.78 ? 1 : 3,
        s = range(0.39, 1.16) * [1, 1.84, 0.99, 0.69][type]
      addPlant(type, p, h - 0.063, s)
    }
  }
  for (let k = 0; k < (main ? 2850 : 470); k++) {
    const x = range(-a.rx * 1.13, a.rx * 1.13),
      z = range(-a.rz * 1.13, a.rz * 1.13),
      p = { x: a.x + x, z: a.z + z },
      h = bare(p, a)
    if (h < -2.5 || (main && dist(p, temple(i)) < 14)) continue
    const v = z + a.rz
    let size = rng() ** 3 * (volcano ? 5.1 : 3.9) + 0.17
    if (road(a, x, z) < 2.1 || (main && v < 64 && Math.abs(x) < 28)) size *= 0.086
    if (size > 0.31 && busy(p, 0.43)) continue
    boulders.push({ ...p, y: h - size * 0.28, yaw: tau * rng(), scale: size, light: range(0.72, 1.11) })
    if (size > 2.2) mark(p, size * 0.69, size * 0.43)
  }
  if (clearing) {
    const keep = (points: Scatter[]) => { let n = 0; for (const point of points) if (dist(point, clearing) > 21) points[n++] = point; points.length = n }
    keep(palms); keep(boulders); leaves.forEach(keep)
    for (let k=barriers.length-1;k>=0;k--) if (dist(barriers[k], clearing) < 19) barriers.splice(k,1)
  }
  const bark = new T.MeshStandardMaterial({
    map: tx.bark,
    normalMap: tx.barkNormal,
    roughnessMap: tx['palm-bark-rough'],
    normalScale: new T.Vector2(1.15, 1.15),
    roughness: 0.95,
    envMapIntensity: 0.72,
    color: 0xe6d6ba,
    vertexColors: true,
  })
  const rock = new T.MeshStandardMaterial({
    map: tx.rock,
    normalMap: tx['rock-normal'],
    normalScale: new T.Vector2(0.74, 0.74),
    roughness: 0.95,
    color: volcano ? 0x676465 : 0xc3b79d,
  })
  const plates = [tx.tree, tx.banana, tx.fern, tx.grassTuft]
  const draw = [
    grove(woods, palmGeometry(false), bark, palms, true),
    grove(woods, palmGeometry(true), canopy(tx.frond, clock, 0.19), palms, true),
    grove(woods, cliffShape(fast), rock, boulders, !fast),
    ...leaves.map((all, n) =>
      grove(
        woods,
        sprays([1.21, 1.23, 1.47, 1.12][n]),
        canopy(plates[n], clock, [0.074, 0.068, 0.05, 0.074][n]),
        all,
        n <= 1,
      ),
    ),
  ]
  if (main)
    for (let k = 0; k < (fast ? 16 : 49); k++) {
      const u = (rng() < 0.5 ? -1 : 1) * range(3.2, 16),
        v = range(8, 57)
      if (road(a, u, v - a.rz) > 1.94) put(kit('Flowers'), u, v, tau * rng(), range(0.65, 1.49))
    }
  const regionalPlants = nativeGrove(woods, a, palms, [...leaves[0], ...leaves[1], ...leaves[2], ...leaves[3]], clock, wind, fast)
  const cullTown = batch(village),
    cullHill = batch(hill)
  parent.updateMatrixWorld(true)
  const f = new T.Frustum(),
    m4 = new T.Matrix4()
  let last = -3
  return {
    barriers,
    parent,
    dispose: regionalPlants.dispose,
    update(cam: T.PerspectiveCamera, p: Point, d: number, quality: number) {
      parent.visible = d < 245
      if (!parent.visible) return
      hill.visible = d < 212
      town.visible = main && dist(place(i, 0, 40), p) < (fast ? 149 : 228)
      if (clock.value - last < (fast ? 0.114 : 0.045)) return
      last = clock.value
      f.setFromProjectionMatrix(m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
      cullTown(cam, f, fast)
      cullHill(cam, f, fast)
      const range = (fast ? 0.55 : 1) * quality
      draw.forEach((v, k) => v(f, cam, [145, 145, 72, 195, 54, 42, 31][k] * range))
      regionalPlants.update(f, cam, quality)
    },
  }
}
