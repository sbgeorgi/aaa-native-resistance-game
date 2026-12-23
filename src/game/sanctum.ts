import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { glowTexture } from './assets'
import { clamp, ground, step, type Point } from './world'

/**
 * The Sparring Court, rebuilt for the "Sanctum Gold" pass.
 *
 * Geometry comes from two Blender-authored props (public/models/court-brazier.glb and
 * court-stele.glb, forged by tools/blender/forge_sanctum.py). Surfaces use the four
 * court-*.jpg PBR maps synthesised by tools/make_court_textures.py.
 * Props are merged by material once, then cloned, so eight braziers and four steles
 * cost a handful of draw calls instead of hundreds.
 */

type TextureSet = Record<string, T.Texture>
type Materials = Record<string, T.Material>

const PAVING = 3.3 // metres covered by one 4x4 slab tile
const RADIUS = 14.4
const STAGE_LIFT = 0.087 // same clearance as the 0.12 stage: no terrain cut, so the paving rides above the high tile

function tiled(tex: T.Texture, x: number, y: number): T.Texture {
  const c = tex.clone()
  c.wrapS = c.wrapT = T.RepeatWrapping
  c.repeat.set(x, y)
  c.needsUpdate = true
  return c
}

function stoneSet(textures: TextureSet, repeat: number, tint: T.ColorRepresentation, normal: number, lift = 0): Materials {
  return {
    CourtStone: new T.MeshStandardMaterial({
      map: tiled(textures['court-albedo'], repeat, repeat),
      normalMap: tiled(textures['court-normal'], repeat, repeat),
      normalScale: new T.Vector2(normal, normal),
      roughnessMap: tiled(textures['court-rough'], repeat, repeat),
      aoMap: tiled(textures['court-ao'], repeat, repeat),
      aoMapIntensity: 0.85,
      color: new T.Color(tint).multiplyScalar(lift || 1),
      roughness: 1,
      metalness: 0.02,
      envMapIntensity: 0.72,
    }),
    CourtStoneDark: new T.MeshStandardMaterial({
      map: tiled(textures['court-albedo'], repeat * 1.7, repeat * 1.7),
      normalMap: tiled(textures['court-normal'], repeat * 1.7, repeat * 1.7),
      normalScale: new T.Vector2(normal * 1.2, normal * 1.2),
      roughnessMap: tiled(textures['court-rough'], repeat * 1.7, repeat * 1.7),
      aoMap: tiled(textures['court-ao'], repeat * 1.7, repeat * 1.7),
      aoMapIntensity: 0.9,
      color: new T.Color(tint).multiplyScalar(0.42),
      roughness: 1,
      metalness: 0.02,
      envMapIntensity: 0.55,
    }),
  }
}

function igniteMaterials(textures: TextureSet): Materials {
  return {
    ...stoneSet(textures, 2.1, 0xfff1dc, 1.25),
    CourtBronze: new T.MeshPhysicalMaterial({
      color: 0x8a5a2e,
      metalness: 0.94,
      roughness: 0.38,
      normalMap: tiled(textures['detail-normal'], 7, 7),
      normalScale: new T.Vector2(0.65, 0.65),
      clearcoat: 0.16,
      clearcoatRoughness: 0.42,
      envMapIntensity: 1.25,
    }),
    CourtGold: new T.MeshPhysicalMaterial({
      color: 0xffc873,
      metalness: 1,
      roughness: 0.26,
      emissive: 0x8e5416,
      emissiveIntensity: 0.42,
      envMapIntensity: 1.45,
    }),
    CourtEmber: new T.MeshStandardMaterial({
      color: 0x220d07,
      emissive: 0xff5412,
      emissiveIntensity: 2.2,
      roughness: 0.72,
      envMapIntensity: 0.5,
    }),
    CourtFlame: new T.MeshStandardMaterial({
      color: 0xffa654,
      emissive: 0xff6a18,
      emissiveIntensity: 2.25,
      roughness: 0.55,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  }
}

/** The plinth, shaft and bowls ship without UVs: wrap the stone round the prop's axis, about one tile per 0.8 m.
 * Runs on non-indexed triangles so a triangle straddling the atan2 seam can be unwrapped instead of smearing the map. */
function cylinderUv(g: T.BufferGeometry) {
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv') as T.BufferAttribute
  for (let v = 0; v < pos.count; v += 3) {
    const u = [0, 1, 2].map((k) => (Math.atan2(pos.getX(v + k), pos.getZ(v + k)) / (Math.PI * 2) + 0.5) * 3)
    const top = Math.max(...u)
    for (let k = 0; k < 3; k++) uv.setXY(v + k, top - u[k] > 1.5 ? u[k] + 3 : u[k], pos.getY(v + k) * 1.25)
  }
}

/** Merge a glTF prop into one mesh per material so it can be instanced cheaply. */
export function dressCourtProp(source: T.Group, textures: TextureSet): T.Group {
  source.updateMatrixWorld(true)
  const materials = igniteMaterials(textures)
  const buckets = new Map<string, T.BufferGeometry[]>()
  source.traverse((node) => {
    if (!(node instanceof T.Mesh)) return
    const key = node.material instanceof T.Material && materials[node.material.name] ? node.material.name : 'CourtStone'
    const geometry = node.geometry.clone()
    geometry.applyMatrix4(node.matrixWorld)
    for (const attr of Object.keys(geometry.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') geometry.deleteAttribute(attr)
    }
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
    const wrap = !geometry.getAttribute('uv')
    if (wrap) geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2))
    geometry.morphAttributes = {}
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    if (flat !== geometry) geometry.dispose()
    if (wrap) cylinderUv(flat)
    flat.clearGroups()
    const list = buckets.get(key)
    if (list) list.push(flat)
    else buckets.set(key, [flat])
  })
  const group = new T.Group()
  for (const [key, list] of buckets) {
    const merged = mergeGeometries(list, false)
    list.forEach((g) => g.dispose())
    if (!merged) continue
    merged.computeBoundingSphere()
    const mesh = new T.Mesh(merged, materials[key])
    mesh.name = key
    mesh.receiveShadow = true
    mesh.castShadow = key !== 'CourtFlame' && key !== 'CourtEmber'
    if (key === 'CourtFlame' || key === 'CourtEmber') mesh.renderOrder = 4
    group.add(mesh)
  }
  return group
}

function pavingGeometry(center: Point): T.BufferGeometry {
  const rings = 46, segments = 128
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [], colors: number[] = []
  const y0 = ground(center) + STAGE_LIFT
  positions.push(center.x, y0, center.z)
  uvs.push(center.x / PAVING, center.z / PAVING)
  colors.push(0.94, 0.92, 0.88)
  for (let i = 1; i <= rings; i++) {
    // Dense, evenly spaced rings follow the island's short ground ripples so no grass
    // can poke through the paving between vertices.
    const r = RADIUS * (i / rings)
    const rim = i === rings
    for (let k = 0; k < segments; k++) {
      const a = (k / segments) * Math.PI * 2
      const p = { x: center.x + Math.cos(a) * r, z: center.z + Math.sin(a) * r }
      const lift = rim ? 0.04 : STAGE_LIFT
      positions.push(p.x, ground(p) + lift, p.z)
      uvs.push(p.x / PAVING, p.z / PAVING)
      // worn rim, slightly darker; subtle radial polish toward the medallion
      const wear = clamp(1 - 0.16 * (i / rings) ** 3 + 0.05 * (0.5 + 0.5 * Math.sin(k * 12.9898 + i * 78.233)))
      colors.push(wear, wear * 0.985, wear * 0.955)
    }
  }
  const ring = (i: number, k: number) => 1 + (i - 1) * segments + (k % segments)
  for (let k = 0; k < segments; k++) indices.push(0, 1 + ((k + 1) % segments), 1 + k)
  for (let i = 1; i < rings; i++) {
    for (let k = 0; k < segments; k++) {
      const a = ring(i, k), b = ring(i, k + 1), c = ring(i + 1, k), d = ring(i + 1, k + 1)
      indices.push(a, d, c, a, b, d)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function inlayRing(center: Point, inner: number, outer: number, lift: number, segments = 96): T.BufferGeometry {
  const g = new T.RingGeometry(inner, outer, segments, 1).rotateX(-Math.PI / 2)
  const pos = g.getAttribute('position') as T.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const p = { x: center.x + pos.getX(i), z: center.z + pos.getZ(i) }
    pos.setXYZ(i, p.x, ground(p) + STAGE_LIFT + lift, p.z) // the ring is built at the origin: move it onto the court
  }
  pos.needsUpdate = true
  g.computeVertexNormals()
  return g
}

function alignToGround(object: T.Object3D, p: Point, yaw: number, lift = 0.05) {
  const h = ground(p)
  const dx = (ground({ x: p.x + 0.6, z: p.z }) - ground({ x: p.x - 0.6, z: p.z })) / 1.2
  const dz = (ground({ x: p.x, z: p.z + 0.6 }) - ground({ x: p.x, z: p.z - 0.6 })) / 1.2
  const normal = new T.Vector3(-dx, 1, -dz).normalize()
  object.position.set(p.x, h + lift, p.z)
  object.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), normal)
  object.rotateY(yaw)
}

export type Court = { root: T.Group; update(t: number): void; barriers: { x: number; z: number; r: number; h: number }[]; douse(p: { x: number; z: number }, r: number, t: number): number }

export function buildCourt(
  parent: T.Object3D,
  center: Point,
  textures: TextureSet,
  props: { brazier: T.Group; stele: T.Group },
  low: boolean,
): Court {
  const root = new T.Group()
  root.name = 'SparringCourt'
  parent.add(root)

  // ---------------------------------------------------------------- paving
  const paving = new T.Mesh(pavingGeometry(center), new T.MeshStandardMaterial({
    map: tiled(textures['court-albedo'], 1, 1),
    normalMap: tiled(textures['court-normal'], 1, 1),
    normalScale: new T.Vector2(1.35, 1.35),
    roughnessMap: tiled(textures['court-rough'], 1, 1),
    aoMap: tiled(textures['court-ao'], 1, 1),
    aoMapIntensity: 0.9,
    color: 0xd9ceba,
    roughness: 0.74,
    metalness: 0.03,
    vertexColors: true,
    envMapIntensity: 0.95,
  }))
  paving.name = 'CourtPaving'
  paving.receiveShadow = true
  root.add(paving)

  // ---------------------------------------------------------------- bronze medallion
  const bronze = new T.MeshPhysicalMaterial({
    color: 0x7d5228, metalness: 0.92, roughness: 0.44, envMapIntensity: 1.15,
    normalMap: tiled(textures['detail-normal'], 9, 9), normalScale: new T.Vector2(0.5, 0.5),
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  })
  const gold = new T.MeshPhysicalMaterial({
    color: 0xffc368, metalness: 1, roughness: 0.31, emissive: 0x4d2c09, emissiveIntensity: 0.3,
    envMapIntensity: 1.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  })
  for (const [inner, outer, lift, mat] of [
    [3.18, 3.42, 0.012, bronze],
    [1.12, 1.26, 0.014, gold],
    [0.30, 0.40, 0.016, gold],
  ] as const) {
    const ring = new T.Mesh(inlayRing(center, inner, outer, lift), mat)
    ring.receiveShadow = true
    root.add(ring)
  }
  // Sun-wheel spokes on the medallion floor (echoes the stele crowns and the brazier bowls)
  const spoke = new T.BoxGeometry(0.085, 0.03, 1.86)
  const rays = new T.InstancedMesh(spoke, gold, 12)
  const dummy = new T.Object3D()
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const p = step(center, a, 2.16)
    dummy.position.set(p.x, ground(p) + STAGE_LIFT + 0.01, p.z)
    dummy.rotation.set(0, Math.PI - a, 0) // step() runs along (sin a, -cos a): local +Z points out from the centre
    dummy.scale.set(i % 2 ? 0.78 : 1, 1, 1)
    dummy.updateMatrix()
    rays.setMatrixAt(i, dummy.matrix)
  }
  rays.receiveShadow = true
  root.add(rays)

  // ---------------------------------------------------------------- ring of worn kerb stones
  const materials = igniteMaterials(textures)
  const count = low ? 28 : 46
  const kerb = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), materials.CourtStone, count)
  const colour = new T.Color()
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.03
    const jitter = 0.15 * Math.sin(i * 2.3)
    const p = step(center, a, RADIUS + 0.22 + jitter)
    dummy.position.set(p.x, ground(p) + 0.13 + 0.035 * Math.sin(i * 1.7), p.z)
    dummy.rotation.set(0.04 * Math.sin(i * 3.1), Math.PI - a + 0.06 * Math.cos(i * 5.2), 0.05 * Math.cos(i * 2.6))
    dummy.scale.set(1.28 + 0.2 * Math.abs(Math.sin(i * 2.9)), 0.30 + 0.14 * Math.abs(Math.cos(i * 1.3)), 0.66)
    dummy.updateMatrix()
    kerb.setMatrixAt(i, dummy.matrix)
    const v = 0.78 + 0.24 * Math.abs(Math.sin(i * 4.7 + 0.6))
    kerb.setColorAt(i, colour.setRGB(v, v * 0.99, v * 0.96))
  }
  kerb.name = 'CourtKerb'
  kerb.castShadow = true
  kerb.receiveShadow = true
  if (kerb.instanceColor) kerb.instanceColor.needsUpdate = true
  root.add(kerb)

  // ---------------------------------------------------------------- Blender-forged braziers
  const brazier = dressCourtProp(props.brazier, textures)
  const stele = dressCourtProp(props.stele, textures)
  const braziers = low ? 4 : 8
  const flames: { mesh: T.Mesh; phase: number; base: T.Vector3; fire: number }[] = []
  const firePoints: { x: number; y: number; z: number; scale: number; out: number }[] = [] // out: the time a doused fire relights
  const lights: T.PointLight[] = [], lightFire: number[] = []
  const barriers: { x: number; z: number; r: number; h: number }[] = [] // the bowls are solid
  for (let i = 0; i < braziers; i++) {
    const a = (i / braziers) * Math.PI * 2 + 0.62
    const p = step(center, a, RADIUS - 0.95)
    const copy = brazier.clone(true)
    const scale = 1.16 + 0.05 * Math.sin(i * 2.1)
    copy.scale.setScalar(scale)
    alignToGround(copy, p, -a + Math.PI + 0.12 * Math.sin(i * 3.7), 0.03)
    root.add(copy)
    const flame = copy.getObjectByName('CourtFlame') as T.Mesh | undefined
    if (flame) flames.push({ mesh: flame, phase: i * 1.37, base: flame.position.clone(), fire: i })
    firePoints.push({ x: p.x, y: ground(p) + 2.05 * scale, z: p.z, scale, out: 0 })
    barriers.push({ x: p.x, z: p.z, r: 0.5 * scale, h: 99 })
    // Point lights add a cost to every lit shader in the scene: two fires carry the glow (one on low)
    if (i % (braziers / (low ? 1 : 2)) === 0 && lights.length < (low ? 1 : 2)) {
      const light = new T.PointLight(0xff7a35, 16, 16, 2)
      light.position.set(p.x, ground(p) + 2.32 * scale, p.z)
      root.add(light)
      lights.push(light)
      lightFire.push(i)
    }
  }

  // ---------------------------------------------------------------- Blender-forged steles
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * Math.PI * 2
    const p = step(center, a, RADIUS + 1.85)
    const copy = stele.clone(true)
    copy.scale.setScalar(0.96 + 0.07 * Math.sin(i * 2.4 + 0.3))
    const toward = Math.atan2(center.x - p.x, center.z - p.z)
    alignToGround(copy, p, toward + 0.1 * Math.sin(i * 4.1), 0.02)
    root.add(copy)
  }

  // Drifting embers: one additive point cloud for every brazier, cheapest possible life in the air.
  const perFire = low ? 6 : 12
  const emberCount = firePoints.length * perFire
  const emberPos = new Float32Array(emberCount * 3)
  const emberCol = new Float32Array(emberCount * 3)
  const seeds = Array.from({ length: emberCount }, (_, i) => ({
    life: 1.6 + 2.3 * Math.abs(Math.sin(i * 12.9)),
    phase: Math.abs(Math.sin(i * 78.233 + 1.7)),
    rise: 0.42 + 0.62 * Math.abs(Math.sin(i * 3.71 + 0.3)),
    swirl: 0.1 + 0.24 * Math.abs(Math.cos(i * 5.1)),
    windX: 0.12 + 0.16 * Math.abs(Math.sin(i * 9.2)),
  }))
  const emberGeo = new T.BufferGeometry()
  emberGeo.setAttribute('position', new T.BufferAttribute(emberPos, 3).setUsage(T.DynamicDrawUsage))
  emberGeo.setAttribute('color', new T.BufferAttribute(emberCol, 3).setUsage(T.DynamicDrawUsage))
  emberGeo.boundingSphere = new T.Sphere(new T.Vector3(center.x, ground(center) + 3, center.z), 26)
  const embers = new T.Points(emberGeo, new T.PointsMaterial({
    size: 0.075, map: glowTexture(true), vertexColors: true, transparent: true, depthWrite: false,
    blending: T.AdditiveBlending, sizeAttenuation: true, opacity: 0.9,
  }))
  embers.name = 'CourtEmbers'
  embers.renderOrder = 5
  root.add(embers)

  const flameMat = flames[0]?.mesh.material as T.MeshStandardMaterial | undefined
  const emberMat = (brazier.getObjectByName('CourtEmber') as T.Mesh | undefined)?.material as T.MeshStandardMaterial | undefined
  const emberBase = emberMat?.emissiveIntensity ?? 3
  const flameBase = flameMat?.emissiveIntensity ?? 3.4

  return {
    root,
    barriers,
    // A Tidecall that lands within r of a bowl puts its fire out for 30 s; the court is never left dark for good
    douse(p: { x: number; z: number }, r: number, t: number) {
      let n = 0
      for (const f of firePoints) if (f.out <= t && Math.hypot(f.x - p.x, f.z - p.z) < r) { f.out = t + 30; n++ }
      return n
    },
    update(t: number) {
      // Flame sway + a shared emissive pulse (one material drives every brazier's fire)
      for (const f of flames) {
        f.mesh.visible = firePoints[f.fire].out <= t
        f.mesh.rotation.y = 0.16 * Math.sin(t * 0.9 + f.phase) + 0.05 * Math.sin(t * 2.7 + f.phase * 2)
        f.mesh.scale.set(1 + 0.035 * Math.sin(t * 5.1 + f.phase), 1 + 0.06 * Math.sin(t * 3.3 + f.phase * 1.7), 1 + 0.035 * Math.cos(t * 4.4 + f.phase))
      }
      const breath = 1 + 0.075 * Math.sin(t * 5.3) + 0.045 * Math.sin(t * 9.1 + 1.3)
      if (flameMat) flameMat.emissiveIntensity = flameBase * breath
      if (emberMat) emberMat.emissiveIntensity = emberBase * (1 + 0.09 * Math.sin(t * 3.7 + 0.6))
      lights.forEach((l, i) => {
        l.intensity = firePoints[lightFire[i]].out > t ? 0 : 16 * (0.86 + 0.12 * Math.sin(t * 7.1 + i * 2.2) + 0.06 * Math.sin(t * 13.3 + i))
      })
      if (emberCount) {
        for (let i = 0; i < emberCount; i++) {
          const f = firePoints[Math.floor(i / perFire)], s = seeds[i]
          const age = (t / s.life + s.phase) % 1
          const k = i * 3
          const r = s.swirl * age + 0.05 * Math.sin(t * 3.1 + s.phase * 20)
          const a = s.phase * 31 + age * 2.7
          emberPos[k] = f.x + Math.cos(a) * r + s.windX * age * age * f.scale
          emberPos[k + 1] = f.y + age * s.rise * f.scale
          emberPos[k + 2] = f.z + Math.sin(a) * r - 0.1 * age * age
          // fade in over the first 8% of life, fade out over the last 55% (additive -> dark = transparent)
          const fade = f.out > t ? 0 : Math.min(1, age / 0.08) * (1 - Math.max(0, (age - 0.45) / 0.55)) ** 1.6
          emberCol[k] = fade * 1.0
          emberCol[k + 1] = fade * (0.42 + 0.34 * (1 - age))
          emberCol[k + 2] = fade * 0.14
        }
        emberGeo.attributes.position.needsUpdate = true
        emberGeo.attributes.color.needsUpdate = true
      }
    },
  }
}
