// 0.26 The islands grew to four times the ground with the same number of plants. The missing ones stand only round the hero: one instanced
// draw per kind of plant whatever the island's size, filled from 24 m cells that are built a few a frame and dropped behind.
import * as T from 'three'
import { rand, type Point, type Site } from './world'
import { wallLook, type Scatter } from './foliage'

export const CELL = 24
export type FillKind = {
  geometry: T.BufferGeometry
  material: T.Material
  per: number // scatter tries a square metre
  reach: number // metres from the hero it is drawn to, before the quality scale
  plant: (p: Point, rng: () => number) => Scatter | null // null: nothing may stand here
}
type Cell = { x: number; z: number; y: number; parts: { n: number; at: Float32Array; tint: Float32Array }[] }
const WIDEST = 1.38 // the Cinematic draw scale

export function floraFill(parent: T.Object3D, a: Site, kinds: FillKind[], budget = 5) {
  const cells = new Map<number, Cell>(), key = (x: number, z: number) => x * 8192 + z
  const far = Math.max(...kinds.map((k) => k.reach))
  const meshes = kinds.map((k) => {
    const mesh = new T.InstancedMesh(k.geometry, k.material, Math.ceil(k.per * Math.PI * (k.reach * WIDEST + CELL) ** 2) + 16)
    mesh.setColorAt(0, new T.Color(1, 1, 1))
    mesh.count = 0
    mesh.visible = false
    mesh.receiveShadow = true // casts none: the shadow pass stays as it was
    mesh.frustumCulled = false
    parent.add(mesh)
    return mesh
  })
  const build = (cx: number, cz: number): Cell => {
    let top = 0, count = 0
    const parts = kinds.map((k, n) => {
      const rng = rand(Math.imul((cx * 73856093) ^ (cz * 19349663) ^ ((a.id * 16 + n + 1) * 83492791), 2654435761) >>> 0)
      rng()
      const tries = Math.floor(k.per * CELL * CELL + rng()), at: number[] = [], tint: number[] = []
      for (let t = 0; t < tries; t++) {
        const s = k.plant({ x: a.x + (cx + rng()) * CELL, z: a.z + (cz + rng()) * CELL }, rng)
        if (!s) continue
        const look = k.material.userData.wall ? wallLook(s.x, s.z) : null, w = s.scale * (look?.w ?? 1)
        const c = Math.cos(s.yaw) * w, d = Math.sin(s.yaw) * w, g = look?.tint
        at.push(c, 0, -d, 0, 0, s.scale * (look?.h ?? 1), 0, 0, d, 0, c, 0, s.x, s.y, s.z, 1)
        tint.push(s.light * (0.91 + Math.abs(Math.sin(s.yaw)) * 0.12) * (g?.[0] ?? 1), s.light * 1.01 * (g?.[1] ?? 1), s.light * 0.92 * (g?.[2] ?? 1))
        top += s.y
        count++
      }
      return { n: at.length / 16, at: new Float32Array(at), tint: new Float32Array(tint) }
    })
    return { x: a.x + (cx + 0.5) * CELL, z: a.z + (cz + 0.5) * CELL, y: count ? top / count : 0, parts }
  }
  const sphere = new T.Sphere(), seen = new T.Vector4(1e9, 0, 0, 0), planes = new T.Vector3()
  let dirty = true
  return {
    cells,
    meshes,
    /** Builds what is missing round the hero (nearest first, `budget` ms a call) and draws the cells in view */
    update(frustum: T.Frustum, hero: Point, scale: number) {
      const wide = far * scale + CELL, todo: [number, number, number][] = []
      for (let cx = Math.floor((hero.x - a.x - wide) / CELL); cx <= Math.floor((hero.x - a.x + wide) / CELL); cx++)
        for (let cz = Math.floor((hero.z - a.z - wide) / CELL); cz <= Math.floor((hero.z - a.z + wide) / CELL); cz++) {
          if (cells.has(key(cx, cz)) || Math.abs((cx + 0.5) * CELL) > a.rx * 1.13 + CELL / 2 || Math.abs((cz + 0.5) * CELL) > a.rz * 1.13 + CELL / 2) continue
          const d = Math.hypot(a.x + (cx + 0.5) * CELL - hero.x, a.z + (cz + 0.5) * CELL - hero.z)
          if (d < wide) todo.push([d, cx, cz])
        }
      if (todo.length) {
        todo.sort((p, q) => p[0] - q[0])
        const start = performance.now()
        for (const [, cx, cz] of todo) {
          cells.set(key(cx, cz), build(cx, cz))
          dirty = true
          if (performance.now() - start > budget) break
        }
      }
      for (const [id, c] of cells) if (Math.hypot(c.x - hero.x, c.z - hero.z) > wide + CELL * 2) { cells.delete(id); dirty = true }
      // the view's first side plane stands for the way the camera looks
      const n = frustum.planes[0].normal
      if (!dirty && Math.hypot(hero.x - seen.x, hero.z - seen.y) < 3 && scale === seen.z && n.dot(planes) > 0.998) return
      dirty = false
      seen.set(hero.x, hero.z, scale, 0)
      planes.copy(n)
      kinds.forEach((k, i) => {
        const mesh = meshes[i], at = mesh.instanceMatrix.array as Float32Array, tint = mesh.instanceColor!.array as Float32Array
        const max = mesh.instanceMatrix.count, range = k.reach * scale + CELL * 0.5
        let write = 0
        for (const c of cells.values()) {
          const part = c.parts[i], d = Math.hypot(c.x - hero.x, c.z - hero.z)
          if (!part.n || d > range || write + part.n > max) continue
          sphere.center.set(c.x, c.y, c.z)
          sphere.radius = CELL * 0.71 + 14
          if (d > CELL && !frustum.intersectsSphere(sphere)) continue
          at.set(part.at, write * 16)
          tint.set(part.tint, write * 3)
          write += part.n
        }
        mesh.count = write
        mesh.visible = !!write
        for (const [buffer, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3]] as const) {
          buffer.clearUpdateRanges()
          buffer.addUpdateRange(0, write * size)
          buffer.needsUpdate = true
        }
      })
    },
    /** A swing cut plants here: their cells are built again without them */
    forget(points: readonly Point[]) {
      for (const p of points) if (cells.delete(key(Math.floor((p.x - a.x) / CELL), Math.floor((p.z - a.z) / CELL)))) dirty = true
    },
    dispose() {
      cells.clear()
      for (const mesh of meshes) { mesh.removeFromParent(); mesh.dispose() }
    },
  }
}
