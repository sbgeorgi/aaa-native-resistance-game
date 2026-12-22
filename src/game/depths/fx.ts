// Everything that moves in a temple: gates, the builders' traps and their tells, kegs, chests, tablets, shrine and
// font; the rite parts are in fx-rites.ts. Reads only sim.delve and sim.time, adds no light, and draws through pools.
import * as T from 'three'
import type { Simulation } from '../simulation'
import type { Dungeon } from '../dungeon'
import type { Gate, Trap } from '../dungeon-plan'
import type { DepthAssets, PropPart } from './assets'
import { fieldLit } from './light'
import { KEG } from '../delve/traps'
import { Pool, puffMaterial } from './fx-pool'
import { telegraphs, type Telegraphs } from './fx-telegraph'
import { riteFx } from './fx-rites'
import type { Point } from '../world'

export const BRONZE = 0xb07a34,
  GOLD = 0xe8b64c,
  IRON = 0x40444e,
  DARK = 0x39342f,
  TURQ = 0x3fe0c8
const TAU = Math.PI * 2
// the split in a secret's wall, as segments across its face
const CRACK = [[0, 0, 0.35, 0.8], [0.35, 0.8, -0.1, 1.5], [-0.1, 1.5, 0.4, 2.3], [0.4, 2.3, 0.15, 3.2], [-0.1, 1.5, -0.8, 2.1], [0.35, 0.8, 0.95, 1.05]]
/** A fixed pseudo-random 0..1 for particle `i`: the picture repeats, nothing is stored */
export const hash = (i: number) => {
  const v = Math.sin(i * 127.1 + 3.7) * 43758.5453
  return v - Math.floor(v)
}
export const cycle = (v: number) => v - Math.floor(v)

export type Kit = ReturnType<typeof makeKit>

function makeKit(hall: T.Object3D, depth: DepthAssets, low: boolean) {
  const root = new T.Group()
  root.name = 'temple-fx'
  hall.add(root)
  const owned: { dispose(): void }[] = []
  const own = <V extends { dispose(): void }>(v: V) => (owned.push(v), v)
  const std = (p: T.MeshStandardMaterialParameters) => own(fieldLit(new T.MeshStandardMaterial(p)))
  const matte = std({ roughness: 0.82, metalness: 0.05 }),
    metal = std({ roughness: 0.36, metalness: 0.78, emissive: 0x100a04 }),
    stoneMat = std({ map: depth.wall.map, normalMap: depth.wall.normalMap, roughnessMap: depth.wall.arm, color: 0xb8b4ae })
  const light = own(new T.MeshBasicMaterial({ transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }))
  const seg = low ? 8 : 14
  const box = own(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)),
    cyl = own(new T.CylinderGeometry(1, 1, 1, seg).translate(0, 0.5, 0)),
    pools: Pool[] = []
  const pool = (geometry: T.BufferGeometry, material: T.Material, cap: number, base?: T.Matrix4) => {
    const p = new Pool(root, geometry, material, cap, base)
    pools.push(p)
    return p
  }
  const flat = (g: T.BufferGeometry) => own(g.rotateX(-Math.PI / 2))
  /** A GLB part squeezed into a unit box standing on the origin */
  const unit = (part: PropPart, width = true) => {
    part.geometry.computeBoundingBox()
    const s = part.geometry.boundingBox!.clone().applyMatrix4(part.matrix).getSize(new T.Vector3())
    const k = width ? 1 / Math.max(s.x, s.z) : 0
    return new T.Matrix4().makeScale(k || 1 / s.x, k || 1 / s.y, k || 1 / s.z).multiply(part.matrix)
  }
  const add = puffMaterial(true),
    soft = puffMaterial(false)
  own(add)
  own(soft)
  const quad = own(new T.PlaneGeometry(1, 1))
  const kit = {
    root,
    low,
    own,
    pool,
    unit,
    block: pool(box, matte, 260), // unit boxes and cylinders stand on their base
    slab: pool(box, stoneMat, 260),
    bar: pool(box, metal, 700),
    rod: pool(cyl, metal, 160),
    drum: pool(cyl, matte, 120),
    hoop: pool(own(new T.TorusGeometry(1, 0.075, 6, low ? 18 : 30)), metal, 220),
    tooth: pool(own(new T.ConeGeometry(1, 1, low ? 5 : 7).translate(0, 0.5, 0)), metal, 1600),
    ball: pool(own(new T.IcosahedronGeometry(1, 1)), metal, 260),
    gem: pool(own(new T.OctahedronGeometry(1)), light, 96),
    beam: pool(box, light, 160),
    disc: pool(flat(new T.CircleGeometry(1, low ? 20 : 36)), light, 64),
    ring: pool(flat(new T.RingGeometry(0.87, 1, low ? 24 : 44)), light, 96),
    shaft: pool(own(new T.CylinderGeometry(1.1, 0.45, 1, seg, 1, true).translate(0, 0.5, 0)), light, 12),
    glow: pool(quad, add, low ? 500 : 1100), // puffs: put(x, y, z, 0, size, alpha, 1, colour)
    dust: pool(quad, soft, low ? 240 : 600),
    marks: telegraphs(),
    /** dust kicked up around a spot; `w`,`d` the spread, `n` puffs */
    puffDust(x: number, y: number, z: number, t: number, w: number, d: number, n: number, seed: number, alpha = 0.45) {
      for (let i = 0; i < (low ? n >> 1 : n); i++) {
        const u = cycle(t * 0.9 + hash(seed + i))
        kit.dust.put(x + (hash(seed + i + 31) - 0.5) * w, y + u * 0.9, z + (hash(seed + i + 67) - 0.5) * d, 0, 0.35 + u * 0.9, alpha * (1 - u), 1, 0x9a8a74)
      }
    },
    /** a small fire: puffs climbing and cooling */
    fire(x: number, y: number, z: number, t: number, size: number, seed: number) {
      for (let i = 0; i < (low ? 5 : 10); i++) {
        const u = cycle(t * 1.6 + hash(seed + i))
        kit.glow.put(x + (hash(seed + i + 5) - 0.5) * size * 0.6 * (1 - u), y + u * size * 1.5, z + (hash(seed + i + 9) - 0.5) * size * 0.6 * (1 - u), 0, size * (0.85 - u * 0.6), 0.75 * (1 - u), 1, u < 0.3 ? 0xffc24a : u < 0.65 ? 0xff7a20 : 0xc8300c)
      }
      kit.glow.put(x, y + size * 0.3, z, 0, size * 2.6, 0.2, 1, 0xff8a30)
    },
    end() {
      for (const p of pools) p.end()
    },
    dispose() {
      for (const p of pools) p.mesh.dispose()
      for (const v of owned) v.dispose()
      kit.marks.dispose()
      root.removeFromParent()
    },
  }
  root.add(kit.marks.mesh)
  return kit
}
export function buildFx(hall: T.Object3D, depth: DepthAssets, low: boolean, dungeon: Dungeon) {
  const kit = makeKit(hall, depth, low),
    plan = dungeon.plan,
    floor = (p: Point) => dungeon.floor(p),
    marks: Telegraphs = kit.marks,
    rites = riteFx(kit, depth, dungeon)

  // chests: the lid swings on its back edge, so it gets its own matrix chain; phones skip the hardware
  const chestParts = (depth.props['loot-chest'] ?? [])
    .filter((p) => !low || /bottom|lid/i.test(p.name))
    .map((p) => {
      const lid = /lid/i.test(p.name)
      p.geometry.computeBoundingBox()
      const b = p.geometry.boundingBox!.clone().applyMatrix4(p.matrix)
      // one pool a chest, so only the ones in view cost triangles
      return { lid, hinge: new T.Vector3(0, b.min.y, b.min.z), matrix: p.matrix, pools: plan.chests.map(() => kit.pool(p.geometry, p.material, 1).cull()) }
    })
  const barrel = (depth.props['inv-barrel'] ?? []).map((p) => kit.pool(p.geometry, p.material, 24, p.matrix))
  // the rolling stone: round enough to roll, rough enough to be quarried (no library rock is either)
  const lump = kit.own(new T.IcosahedronGeometry(0.5, low ? 2 : 4)),
    hewn = lump.getAttribute('position')
  for (let i = 0; i < hewn.count; i++) {
    const x = hewn.getX(i),
      y = hewn.getY(i),
      z = hewn.getZ(i),
      k = 1 + 0.06 * Math.sin(x * 11 + y * 5) * Math.sin(z * 9 - x * 7) + 0.035 * Math.sin(y * 23 + z * 17)
    hewn.setXYZ(i, x * k, y * k, z * k)
  }
  lump.computeVertexNormals()
  const rock = kit.pool(lump, kit.own(fieldLit(new T.MeshStandardMaterial({ map: depth.wall.map, normalMap: depth.wall.normalMap, roughness: 0.85, flatShading: true }))), 8)
  const basin = plan.font
    ? kit.pool(
        kit.own(new T.LatheGeometry([[0.01, 0], [0.55, 0], [0.34, 0.22], [0.3, 0.62], [0.95, 0.82], [1.08, 1], [0.92, 1.02], [0.78, 0.9], [0.01, 0.82]].map(([x, y]) => new T.Vector2(x, y)), low ? 14 : 24)),
        kit.own(fieldLit(new T.MeshStandardMaterial({ map: depth.floor.map, normalMap: depth.floor.normalMap, color: 0x827c70, roughness: 0.7 }))),
        1,
      )
    : null

  const chestM = new T.Matrix4(),
    partM = new T.Matrix4(),
    turnM = new T.Matrix4(),
    quat = new T.Quaternion(),
    at = new T.Vector3(),
    size = new T.Vector3()
  const a = { x: 0, z: 0 },
    b = { x: 0, z: 0 },
    c = { x: 0, z: 0 },
    d = { x: 0, z: 0 }
  // a floor strip from (x0,z0) to (x1,z1), half widths w0 and w1: the telegraph of traps
  const lane = (x0: number, z0: number, x1: number, z1: number, w0: number, w1: number, fill: number, live: boolean, strength: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0) || 1,
      sx = -(z1 - z0) / len,
      sz = (x1 - x0) / len
    a.x = x0 - sx * w0
    a.z = z0 - sz * w0
    b.x = x0 + sx * w0
    b.z = z0 + sz * w0
    c.x = x1 + sx * w1
    c.z = z1 + sz * w1
    d.x = x1 - sx * w1
    d.z = z1 - sz * w1
    marks.lane(a, b, c, d, fill, live, floor, strength)
  }

  function gate(g: Gate, open: number, t: number) {
    if (open >= 0.999) return
    const ry = g.across ? 0 : Math.PI / 2,
      ux = g.across ? 1 : 0,
      uz = g.across ? 0 : 1,
      moving = open > 0.001,
      shake = moving ? Math.sin(t * 47 + g.id) * 0.025 : 0,
      x = g.x + uz * shake,
      z = g.z + ux * shake
    if (g.kind === 'sealed') {
      // the warden door: one carved slab that grinds down into its sill
      const y = g.h - open * 3.75
      kit.slab.put(x, y, z, ry, g.width, 3.6, 0.55)
      kit.bar.put(x, y + 3.45, z, ry, g.width + 0.1, 0.18, 0.66, BRONZE)
      kit.bar.put(x, y + 0.5, z, ry, g.width + 0.1, 0.1, 0.62, BRONZE)
      for (const side of [-1, 1]) {
        const fx = x + uz * side * 0.3,
          fz = z + ux * side * 0.3
        rites.seal(fx, y + 1.9, fz, ry + (side < 0 ? Math.PI : 0), Math.min(1.25, g.width * 0.36))
        kit.hoop.put(fx, y + 1.9, fz, ry, Math.min(1.3, g.width * 0.38), Math.min(1.3, g.width * 0.38), 1, GOLD)
      }
    } else if (g.kind === 'ambush') {
      // a portcullis that drops out of the dark
      const y = g.h + open * 3.7,
        n = Math.max(3, Math.round(g.width / 0.48))
      for (let i = 0; i < n; i++) {
        const o = ((i + 0.5) / n - 0.5) * g.width
        kit.bar.put(x + ux * o, y + 0.28, z + uz * o, ry, 0.1, 3.2, 0.1, IRON)
        kit.tooth.put(x + ux * o, y + 0.3, z + uz * o, ry, 0.11, 0.3, 0.11, BRONZE, Math.PI)
      }
      for (const h of [0.75, 1.9, 3.1]) kit.bar.put(x, y + h, z, ry, g.width, 0.12, 0.16, IRON)
    } else {
      // a cracked wall: courses of loose blocks that tumble and settle; the split shows on both faces while it stands
      if (open < 0.02)
        for (const side of [-1, 1])
          for (const [x0, y0, x1, y1] of CRACK) {
            const fx = g.x + Math.cos(ry) * x0 + Math.sin(ry) * side * 0.37,
              fz = g.z - Math.sin(ry) * x0 + Math.cos(ry) * side * 0.37
            kit.block.put(fx, g.h + y0, fz, ry, 0.06, Math.hypot(x1 - x0, y1 - y0), 0.02, 0x0a0604, 0, Math.atan2(x0 - x1, y1 - y0))
          }
      const cols = Math.max(2, Math.round(g.width / 1.1))
      for (let r = 0; r < 4; r++)
        for (let i = 0; i < cols; i++) {
          const k = g.id * 97 + r * 13 + i,
            o = ((i + 0.5) / cols - 0.5) * g.width,
            fall = open * open,
            away = (hash(k) - 0.5) * open * 2.4
          kit.slab.put(x + ux * o + uz * away, g.h + r * 0.85 * (1 - fall) - open * 0.5, z + uz * o + ux * away, ry + (hash(k + 1) - 0.5) * (0.08 + open), (g.width / cols) * 0.97, 0.84, 0.55 + hash(k + 2) * 0.16, 0xd8d0c4, (hash(k + 3) - 0.5) * fall * 2, (hash(k + 4) - 0.5) * (0.03 + fall * 2))
        }
    }
    if (moving) kit.puffDust(g.x, g.h, g.z, t, ux * g.width + 0.8, uz * g.width + 0.8, 26, g.id * 50, 0.6)
  }

  function trap(trap: Trap, n: number, sim: Simulation) {
    const s = sim.delve!.trap(n, sim.time),
      t = sim.time,
      tell = s.live ? 1 : s.tell,
      seed = n * 100,
      base = floor(trap)
    if (trap.type === 'spikes') {
      const gap = low ? 0.62 : 0.48,
        nx = Math.max(2, Math.round(trap.w / gap)),
        nz = Math.max(2, Math.round(trap.d / gap)),
        // they spring up at once and sink back over the first part of the next cycle
        rise = s.live ? 1 : tell > 0 ? 0.13 + Math.sin(t * 42 + n) * 0.04 * tell : Math.max(0.035, 1 - s.k / 0.06)
      kit.block.put(trap.x, base - 0.03, trap.z, 0, trap.w + 0.12, 0.06, trap.d + 0.12, DARK)
      for (const side of [-1, 1]) {
        kit.bar.put(trap.x + (side * trap.w) / 2, base, trap.z, 0, 0.12, 0.07, trap.d + 0.2, BRONZE)
        kit.bar.put(trap.x, base, trap.z + (side * trap.d) / 2, 0, trap.w + 0.2, 0.07, 0.12, BRONZE)
      }
      for (let i = 0; i < nx; i++)
        for (let k = 0; k < nz; k++) {
          const x = trap.x - trap.w / 2 + ((i + 0.5) / nx) * trap.w,
            z = trap.z - trap.d / 2 + ((k + 0.5) / nz) * trap.d
          kit.tooth.put(x, base + 0.02, z, 0, 0.085, rise * (0.85 + hash(seed + i * 17 + k) * 0.3), 0.085, s.live ? 0xd8c9a4 : 0x9c8a68)
        }
      if (tell > 0) lane(trap.x, trap.z - trap.d / 2, trap.x, trap.z + trap.d / 2, trap.w / 2, trap.w / 2, tell, s.live, Math.min(0.85, tell * 2.5))
      if (tell > 0 && !s.live) kit.puffDust(trap.x, base, trap.z, t * 2.2, trap.w, trap.d, 14, seed, 0.5 * tell)
    } else if (trap.type === 'pendulum') {
      // a bronze crescent on a long arm: the arc is true, so it lifts a little at the ends
      const arm = 5.6,
        pivot = base + arm + 0.95,
        off = trap.across ? s.x - trap.x : s.z - trap.z,
        swing = Math.asin(Math.max(-1, Math.min(1, off / arm))),
        ry = trap.across ? 0 : -Math.PI / 2
      rites.blade(trap.x, pivot, trap.z, ry, swing, arm)
      const span = trap.reach + 1.1,
        px = trap.across ? 0 : 1,
        pz = trap.across ? 1 : 0
      kit.bar.put(trap.x, pivot, trap.z, ry, span * 2, 0.34, 0.4, DARK)
      kit.ball.put(trap.x, pivot + 0.1, trap.z, ry, 0.3, 0.3, 0.45, BRONZE)
      for (const side of [-1, 1]) {
        const x = trap.x + side * span * (trap.across ? 1 : 0),
          z = trap.z + side * span * (trap.across ? 0 : 1)
        kit.slab.put(x, base, z, ry, 0.5, pivot - base + 0.45, 0.6)
        kit.bar.put(x, pivot + 0.45, z, ry, 0.68, 0.16, 0.76, BRONZE)
      }
      // the scored track, and the bite's own shadow running along it
      kit.block.put(trap.x, base + 0.004, trap.z, ry, trap.reach * 2 + 1.7, 0.012, 0.18, 0x14100c)
      lane(s.x - px * 0.55, s.z - pz * 0.55, s.x + px * 0.55, s.z + pz * 0.55, 0.85, 0.85, 1, true, 0.45)
      if (s.tell > 0.6) kit.glow.put(s.x, base + 0.6, s.z, 0, 1.3, (s.tell - 0.6) * 0.8, 1, 0xffd9a0)
    } else if (trap.type === 'boulder') {
      const dx = trap.x2 - trap.x,
        dz = trap.z2 - trap.z,
        run = Math.hypot(dx, dz) || 1,
        rolled = Math.hypot(s.x - trap.x, s.z - trap.z),
        shake = !s.live && tell > 0 ? tell * 0.07 : 0,
        // back at the head of the run it drops in again rather than popping
        born = s.live ? 1 : Math.min(1, 0.15 + s.k * 7),
        x = s.x + Math.sin(t * 39) * shake,
        z = s.z + Math.cos(t * 33) * shake,
        y = floor(s) + trap.r * born + (1 - born) * 2 + (s.live ? Math.abs(Math.sin(rolled * 2.3)) * 0.06 : 0)
      quat.setFromAxisAngle(at.set(dz / run, 0, -dx / run), rolled / trap.r)
      partM.compose(at.set(x, y, z), quat, size.setScalar(trap.r * 2 * born))
      rock.raw(partM, 0xb8ac9a)
      for (const end of [0, 1]) kit.hoop.put(trap.x + dx * end, base + 0.05, trap.z + dz * end, 0, trap.r + 0.25, trap.r + 0.25, 1, DARK, Math.PI / 2)
      if (tell > 0) lane(s.live ? s.x : trap.x, s.live ? s.z : trap.z, trap.x2, trap.z2, trap.r + 0.3, trap.r + 0.3, tell, s.live, Math.min(1, tell * 2))
      if (s.live) kit.puffDust(s.x - (dx / run) * 0.8, floor(s), s.z - (dz / run) * 0.8, t * 1.8, trap.r * 2, trap.r * 2, 18, seed, 0.55)
      else if (tell > 0) kit.puffDust(trap.x, base, trap.z, t * 2.4, trap.r * 3, trap.r * 3, 16, seed, 0.6 * tell)
    } else {
      const sx = Math.sin(trap.yaw),
        sz = Math.cos(trap.yaw),
        flame = trap.type === 'flame',
        mouth = 0.45 + trap.reach * 0.13
      // the spout: a bronze collar round a dark throat
      kit.drum.put(trap.x - sx * 0.3, trap.y, trap.z - sz * 0.3, trap.yaw, 0.3, 0.32, 0.3, DARK, Math.PI / 2)
      kit.hoop.put(trap.x + sx * 0.03, trap.y, trap.z + sz * 0.03, trap.yaw, 0.34, 0.34, 2, BRONZE)
      if (tell > 0) lane(trap.x, trap.z, trap.x + sx * trap.reach, trap.z + sz * trap.reach, 0.45, mouth, tell, s.live, Math.min(0.85, tell * 2.5))
      if (!s.live && tell > 0) {
        // the hiss: a glowing throat and short sputters
        kit.glow.put(trap.x + sx * 0.1, trap.y, trap.z + sz * 0.1, 0, 0.5 + tell * 0.7, 0.5 + 0.4 * tell, 1, flame ? 0xff8a20 : 0xbff4ff)
        for (let i = 0; i < 6; i++) {
          const u = cycle(t * 3 + hash(seed + i)),
            f = 0.15 + u * 0.9 * tell
          ;(flame ? kit.glow : kit.dust).put(trap.x + sx * f + (hash(seed + i + 3) - 0.5) * 0.3, trap.y + (hash(seed + i + 4) - 0.5) * 0.25, trap.z + sz * f + (hash(seed + i + 8) - 0.5) * 0.3, 0, 0.16 + u * 0.22, (1 - u) * 0.85, 1, flame ? 0xffb040 : 0xe6fbff)
        }
      }
      if (s.live) {
        const count = low ? 26 : 56
        for (let i = 0; i < count; i++) {
          const u = cycle(t * (flame ? 1.9 : 2.5) + (i + hash(seed + i)) / count),
            f = u * trap.reach,
            side = (hash(seed + i + 11) - 0.5) * (0.45 + f * 0.13) * 1.6,
            y = trap.y + (hash(seed + i + 23) - 0.5) * (0.15 + u * 0.5) - (flame ? u * 0.3 : u * u * 0.9),
            x = trap.x + sx * f + sz * side,
            z = trap.z + sz * f - sx * side
          if (flame) kit.glow.put(x, y, z, 0, 0.45 + u * 1.15, 0.85 * (1 - u * 0.55), 1, u < 0.25 ? 0xffc24a : u < 0.6 ? 0xff6e18 : 0xb02a0a)
          else kit.dust.put(x, y, z, 0, 0.4 + u * 0.85, 0.7 * (1 - u * 0.45), 1, i % 3 ? 0x9fe2ea : 0xf2feff)
        }
        kit.glow.put(trap.x + sx * 0.25, trap.y, trap.z + sz * 0.25, 0, 1.1, 0.7, 1, flame ? 0xffb040 : 0x9ff0ff)
      }
    }
  }

  return {
    update(sim: Simulation) {
      const delve = sim.delve
      if (!delve) return
      const t = sim.time
      marks.begin()
      for (const g of plan.gates) gate(g, delve.gates[g.id] ?? (g.open ? 1 : 0), t)
      for (let i = 0; i < plan.traps.length; i++) trap(plan.traps[i], i, sim)

      for (const keg of delve.kegs) {
        if (keg.gone) continue
        const lit = keg.fuse > 0,
          swell = lit ? 1 + 0.08 * Math.sin(t * 40) : 1
        for (const p of barrel) p.put(keg.x, keg.y, keg.z, hash(keg.id) * TAU, swell, swell, swell, lit ? 0xffb090 : 0xffffff)
        for (const h of [0.2, 0.66]) kit.hoop.put(keg.x, keg.y + h, keg.z, 0, 0.39 * swell, 0.39 * swell, 1, IRON, Math.PI / 2)
        // the fuse: a cord on the lid, spitting once it burns
        kit.bar.put(keg.x, keg.y + 0.84, keg.z, 0, 0.035, 0.2, 0.035, 0x1c140c, 0, 0.35)
        if (!lit) continue
        for (let i = 0; i < 9; i++) {
          const u = cycle(t * 4 + hash(keg.id * 31 + i))
          kit.glow.put(keg.x - 0.07 + (hash(i) - 0.5) * u * 0.8, keg.y + 1.03 + u * 0.35 * hash(i + 2), keg.z + (hash(i + 5) - 0.5) * u * 0.8, 0, 0.14 + (i ? 0 : 0.5), 1 - u * 0.7, 1, i % 2 ? 0xfff0b0 : 0xff8a20)
        }
        marks.add({ kind: 'circle', x: keg.x, z: keg.z, r: KEG.heroR, arm: KEG.fuse, share: 0 }, Math.max(0, KEG.fuse - keg.fuse), floor)
      }

      for (let n = 0; n < plan.chests.length; n++) {
        const chest = plan.chests[n]
        const open = delve.chests[chest.id] ?? 0,
          k = chest.tier === 3 ? 1.45 : 1.15,
          dirty = chest.cursed ? 0xc0a0ff : 0xffffff
        chestM.makeRotationY(chest.yaw).scale(size.setScalar(k)).setPosition(chest.x, chest.y, chest.z)
        for (const p of chestParts) {
          partM.copy(chestM)
          if (p.lid) partM.multiply(turnM.makeTranslation(p.hinge.x, p.hinge.y, p.hinge.z)).multiply(turnM.makeRotationX(-open * 1.9)).multiply(turnM.makeTranslation(-p.hinge.x, -p.hinge.y, -p.hinge.z))
          p.pools[n].raw(partM.multiply(p.matrix), dirty)
        }
        const tone = chest.cursed ? 0xa070ff : 0xffcc60
        if (open <= 0.01) kit.glow.put(chest.x, chest.y + 0.5 * k, chest.z, 0, 0.5, 0.12 + 0.1 * Math.sin(t * 2 + chest.id), 1, tone)
        else {
          kit.glow.put(chest.x, chest.y + 0.55 * k, chest.z, 0, 1.5 * open * k, 0.75, 1, tone)
          // a shaft of light that thins once the lid is fully back
          kit.shaft.put(chest.x, chest.y + 0.35 * k, chest.z, 0, 0.42 * k, 2.4 * open, 0.42 * k, tone, 0, 0, 0.05 + 0.08 * (1 - open))
          for (let i = 0; i < (low ? 6 : 14); i++) {
            const u = cycle(t * 0.45 + hash(chest.id * 40 + i))
            kit.glow.put(chest.x + (hash(i + 1) - 0.5) * 0.8, chest.y + 0.4 + u * 2 * open, chest.z + (hash(i + 2) - 0.5) * 0.6, 0, 0.1, (1 - u) * open, 1, tone)
          }
        }
      }

      for (const stele of plan.steles) {
        if (delve.tablets[stele.n]) continue
        const bob = Math.sin(t * 2.2 + stele.n) * 0.09
        kit.gem.put(stele.x, stele.y + 2.55 + bob, stele.z, t * 0.9, 0.14, 0.24, 0.14, TURQ, 0, 0, 1.5)
        kit.glow.put(stele.x, stele.y + 2.55 + bob, stele.z, 0, 0.9, 0.3, 1, TURQ)
        kit.ring.put(stele.x, stele.y + 0.05, stele.z, 0, 0.95, 1, 0.95, TURQ, 0, 0, 0.35 + 0.2 * Math.sin(t * 2.2))
      }

      const shrine = plan.shrineRoom
      if (shrine) {
        const y = floor(shrine)
        for (const [r, g] of [[1.6, 0.5], [1.15, 0.3]]) kit.ring.put(shrine.x, y + 0.05, shrine.z, 0, r, 1, r, TURQ, 0, 0, g + 0.1 * Math.sin(t * 1.4))
        for (let i = 0; i < (low ? 8 : 18); i++) {
          const u = cycle(t * 0.22 + hash(900 + i)),
            angle = hash(930 + i) * TAU + t * 0.25
          kit.glow.put(shrine.x + Math.sin(angle) * 1.3, y + u * 2.6, shrine.z + Math.cos(angle) * 1.3, 0, 0.12, Math.sin(u * Math.PI), 1, i % 3 ? TURQ : GOLD)
        }
      }
      const font = plan.font
      if (font && basin) {
        const dry = !!delve.run?.done.includes('f')
        basin.put(font.x, font.y, font.z, 0, 1, 1, 1)
        kit.hoop.put(font.x, font.y + 1.01, font.z, 0, 1.01, 1.01, 0.7, BRONZE, Math.PI / 2)
        if (!dry) {
          kit.drum.put(font.x, font.y + 0.88, font.z, 0, 0.84, 0.05, 0.84, 0x0e5a54)
          kit.disc.put(font.x, font.y + 0.94, font.z, 0, 0.8, 1, 0.8, TURQ, 0, 0, 0.16 + 0.05 * Math.sin(t * 2))
          for (const i of [0, 1]) {
            const u = cycle(t * 0.4 + i * 0.5)
            kit.ring.put(font.x, font.y + 0.945, font.z, 0, 0.1 + u * 0.68, 1, 0.1 + u * 0.68, TURQ, 0, 0, 0.6 * (1 - u))
          }
          for (let i = 0; i < (low ? 5 : 12); i++) {
            const u = cycle(t * 0.3 + hash(960 + i))
            kit.glow.put(font.x + (hash(970 + i) - 0.5) * 1.2, font.y + 1 + u * 1.4, font.z + (hash(980 + i) - 0.5) * 1.2, 0, 0.1, Math.sin(u * Math.PI), 1, TURQ)
          }
        }
      }

      rites.draw(delve.rite, t)
      marks.end()
      kit.end()
    },
    dispose() {
      rites.dispose()
      kit.dispose()
    },
  }
}
