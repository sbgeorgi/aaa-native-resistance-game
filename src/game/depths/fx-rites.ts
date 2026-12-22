// The eight rites' parts, drawn from RiteView alone (on, glow, mark), plus the two shapes they share with fx.ts.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Dungeon } from '../dungeon'
import type { DepthAssets } from './assets'
import type { RitePart, RiteView } from '../delve/view'
import { fieldLit } from './light'
import { BRONZE, DARK, GOLD, IRON, TURQ, cycle, hash, type Kit } from './fx'

const Q = Math.PI / 2
const NOTES = [0xffc040, 0x30e0c0, 0xa878ff, 0x90e060]
const LIT = 0xfff0b8

export function riteFx(kit: Kit, depth: DepthAssets, dungeon: Dungeon) {
  const { own, pool } = kit

  const seal = depth.surfaces['sun-seal-disc']
  const discs = pool(
    own(new T.CircleGeometry(1, kit.low ? 24 : 40)),
    own(fieldLit(new T.MeshStandardMaterial({ map: seal?.map ?? null, normalMap: seal?.normalMap ?? null, color: 0xffffff, roughness: 0.45, metalness: 0.35, side: T.DoubleSide, emissive: 0x241804 }))),
    12,
  )
  // the bronze crescent: a half disc below the arm, hollowed from above
  const shape = new T.Shape()
  shape.absarc(0, 0, 1.35, Math.PI, Math.PI * 2, false)
  shape.quadraticCurveTo(0, -0.62, -1.35, 0)
  const crescent = own(new T.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1, curveSegments: kit.low ? 10 : 20 }).translate(0, 0.25, -0.045).scale(0.68, 0.8, 1))
  const blades = pool(crescent, own(fieldLit(new T.MeshStandardMaterial({ color: 0xcf9446, metalness: 0.72, roughness: 0.26, emissive: 0x241204 }))), 16)
  const spokes = [new T.TorusGeometry(0.62, 0.075, 6, kit.low ? 16 : 28), new T.CylinderGeometry(0.15, 0.15, 0.22, 10).rotateX(Q), ...[0, 1, 2, 3].map((i) => new T.BoxGeometry(1.5, 0.085, 0.085).rotateZ((i * Math.PI) / 4))]
  const wheels = pool(own(mergeGeometries(spokes)), own(fieldLit(new T.MeshStandardMaterial({ metalness: 0.7, roughness: 0.4 }))), 8)
  for (const g of spokes) g.dispose()

  const rocks = (depth.stones['rock-moss-set'] ?? []).slice(0, 4).map((parts) => parts.map((p) => pool(p.geometry, p.material, 4, kit.unit(p, false))))
  const bowls = (depth.props['brazier-stone-ring'] ?? []).map((p) => pool(p.geometry, p.material, 8, kit.unit(p)))

  // the sluice's flood: its own ripple map so scrolling it moves nobody else's floor
  const ripple = depth.floor.normalMap.clone()
  ripple.wrapS = ripple.wrapT = T.RepeatWrapping
  ripple.repeat.set(4, 4)
  own(ripple)
  const water = new T.Mesh(
    own(new T.PlaneGeometry(1, 1).rotateX(-Q)),
    own(new T.MeshStandardMaterial({ color: 0x1c6a6c, emissive: 0x06201f, normalMap: ripple, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.6, depthWrite: false })),
  )
  water.visible = false
  water.renderOrder = 2
  kit.root.add(water)

  /** `n` studs on a small circle: the number carved on a part */
  const studs = (x: number, y: number, z: number, n: number, r: number, color: number) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      kit.ball.put(x + (n > 1 ? Math.sin(a) * r : 0), y, z - (n > 1 ? Math.cos(a) * r : 0), 0, 0.085, 0.06, 0.085, color)
    }
  }
  const ring = (x: number, y: number, z: number, r: number, color: number, gain = 1) => kit.ring.put(x, y, z, 0, r, 1, r, color, 0, 0, gain)
  const disc = (x: number, y: number, z: number, r: number, color: number, gain = 1) => kit.disc.put(x, y, z, 0, r, 1, r, color, 0, 0, gain)
  const puff = (x: number, y: number, z: number, size: number, alpha: number, color: number) => kit.glow.put(x, y, z, 0, size, alpha, 1, color)
  /** a thin strip of light or metal from a to b, on the flat */
  const span = (p: typeof kit.beam, x0: number, z0: number, x1: number, z1: number, y: number, thick: number, color: number, gain = 1) =>
    p.put((x0 + x1) / 2, y - thick / 2, (z0 + z1) / 2, Math.atan2(x1 - x0, z1 - z0), thick, thick, Math.hypot(x1 - x0, z1 - z0), color, 0, 0, gain)

  function part(p: RitePart, rite: RiteView, t: number) {
    const { x, y, z, on, glow } = p,
      // rite yaws are world yaws (0 = north, -z); three turns the other way round
      face = Math.PI - p.yaw,
      mark = p.mark ?? 0,
      wave = Math.sin(t * 3 + p.id * 1.7)
    switch (p.kind) {
      case 'source': {
        kit.block.put(x, y, z, face, 0.7, 0.95, 0.7, 0x8c8274)
        kit.hoop.put(x, y + 1.25, z, face, 0.38, 0.38, 2, GOLD)
        kit.ball.put(x, y + 1.25, z, t, 0.2, 0.2, 0.2, LIT)
        puff(x, y + 1.25, z, 1.3 + wave * 0.1, 0.8, 0xffc860)
        break
      }
      case 'mirror': {
        kit.drum.put(x, y, z, 0, 0.42, 0.14, 0.42, 0x6e665a)
        kit.rod.put(x, y, z, 0, 0.08, 0.75, 0.08, BRONZE)
        discs.put(x, y + 1.25, z, face, 0.56, 0.56, 1, on ? 0xfff2c0 : 0xc89858)
        kit.hoop.put(x, y + 1.25, z, face, 0.6, 0.6, 1.3, on ? GOLD : BRONZE)
        // the notch in the floor: the way this mirror should face
        const want = Math.PI - (Math.PI / 4 + mark * Q),
          nx = Math.sin(want),
          nz = Math.cos(want)
        span(kit.bar, x + nx * 0.5, z + nz * 0.5, x + nx * 1.35, z + nz * 1.35, y + 0.04, 0.09, GOLD)
        kit.tooth.put(x + nx * 1.35, y + 0.04, z + nz * 1.35, want, 0.16, 0.32, 0.05, GOLD, Q)
        if (on) puff(x, y + 1.25, z, 0.9, 0.5, 0xffd070)
        break
      }
      case 'target': {
        discs.put(x, y + 0.06, z, 0, 1.15, 1.15, 1, on ? 0xfff2c0 : 0x9c8c70, -Q)
        ring(x, y + 0.08, z, 1.35, GOLD, on ? 1.6 : 0.35)
        if (!on) break
        puff(x, y + 1.1, z, 2.6, 0.5, 0xffc040)
        kit.shaft.put(x, y, z, 0, 0.7, 3.4, 0.7, 0xffcc60, 0, 0, 0.25)
        break
      }
      case 'wheel': {
        const turning = !on && glow > 0
        kit.block.put(x - Math.sin(face) * 0.3, y, z - Math.cos(face) * 0.3, face, 0.5, 1.25, 0.35, 0x8c8274)
        wheels.put(x, y + 1.2, z, face, 1, 1, 1, on ? GOLD : BRONZE, 0, turning ? -glow * 9 : on ? 0.4 : 0)
        kit.gem.put(x, y + 2.15, z, t, 0.12, 0.2, 0.12, on ? TURQ : 0x5a3a20, 0, 0, on ? 1.6 : 1)
        if (on) puff(x, y + 2.15, z, 0.8, 0.5, TURQ)
        ring(x, y + 0.05, z, 1.1, on ? TURQ : GOLD, on ? 0.8 : 0.3)
        if (turning) disc(x, y + 0.06, z, 1.1 * glow, GOLD, 0.6)
        break
      }
      case 'lever': {
        const tilt = on ? 0.65 : -0.65
        kit.block.put(x, y, z, 0, 0.6, 0.32, 0.9, 0x7a7266)
        kit.rod.put(x, y + 0.25, z, 0, 0.065, 1.05, 0.065, IRON, -tilt)
        kit.ball.put(x, y + 0.25 + Math.cos(tilt) * 1.05, z - Math.sin(tilt) * 1.05, 0, 0.16, 0.16, 0.16, on ? GOLD : BRONZE)
        // its thread on the loom behind: raised when the lever is up
        const high = on ? 2.7 : 0.45
        for (const s of [-0.34, 0.34]) kit.bar.put(x + s, y, z - 0.75, 0, 0.1, 2.9, 0.1, DARK)
        kit.bar.put(x, y + 2.86, z - 0.75, 0, 0.8, 0.1, 0.14, BRONZE)
        kit.beam.put(x, y, z - 0.75, 0, 0.09, high, 0.04, on ? GOLD : 0x8a5a30, 0, 0, on ? 1.5 : 0.8)
        kit.bar.put(x, y + high, z - 0.75, 0, 0.55, 0.12, 0.16, on ? GOLD : IRON)
        // the knot: a lever still to pull
        if (mark && !rite.solved) {
          kit.hoop.put(x, y + 0.36, z + 0.28, 0, 0.19, 0.19, 1.8, TURQ, Q)
          puff(x, y + 0.42, z + 0.28, 0.7, 0.45 + 0.15 * wave, TURQ)
        }
        break
      }
      case 'stone': {
        const color = NOTES[mark % 4]
        for (const s of rocks[p.id % rocks.length] ?? []) s.put(x, y - 0.08, z, p.id * 2.1, 0.85, 1.5, 0.85, 0xc8c0b8)
        kit.gem.put(x, y + 1.85, z, t * 0.6, 0.2, 0.3, 0.2, color, 0, 0, 0.6 + glow * 1.4)
        ring(x, y + 0.05, z, 0.9, color, 0.45 + glow)
        if (glow <= 0.01) break
        // the note: a flash and a ring of sound running outward
        puff(x, y + 1.6, z, 1.2 + glow * 1.6, glow * 0.85, color)
        ring(x, y + 0.08, z, 0.9 + (1 - glow) * 1.7, color, glow * 1.6)
        ring(x, y + 1.85, z, 0.35 + (1 - glow) * 0.9, color, glow)
        break
      }
      case 'plate': {
        kit.drum.put(x, y - 0.04, z, 0, 0.82, on || glow ? 0.07 : 0.12, 0.82, on ? 0xc8a860 : 0x6c665c)
        const top = y + (on || glow ? 0.05 : 0.1)
        ring(x, top + 0.01, z, 0.76, glow ? TURQ : GOLD, on || glow ? 1.6 : 0.25)
        studs(x, top + 0.02, z, mark + 1, 0.36, on ? DARK : GOLD)
        if (on) {
          disc(x, top + 0.015, z, 0.7, GOLD, 0.5)
          puff(x, top + 0.4, z, 0.9, 0.22, 0xffd070)
        }
        break
      }
      case 'circle': {
        kit.hoop.put(x, y + 0.04, z, 0, 2.2, 2.2, 0.8, on ? GOLD : BRONZE, Q)
        studs(x, y + 0.1, z, mark + 1, 0.42, on || glow ? LIT : BRONZE)
        ring(x, y + 0.06, z, 2.1, on ? GOLD : TURQ, on ? 1.4 : glow ? 1 : 0.15)
        if (on) disc(x, y + 0.05, z, 2.05, GOLD, 0.3)
        else if (glow > 0) disc(x, y + 0.05, z, 2.05 * glow, TURQ, 0.45)
        if (!on && !glow) break
        for (let i = 0; i < (kit.low ? 7 : 16); i++) {
          const u = cycle(t * (on ? 0.3 : 0.6) + hash(p.id * 50 + i)),
            a = hash(p.id * 50 + i + 1) * Math.PI * 2
          puff(x + Math.sin(a) * 2.1, y + u * (on ? 1.8 : 0.4 + glow * 1.6), z + Math.cos(a) * 2.1, 0.14, Math.sin(u * Math.PI), on ? GOLD : TURQ)
        }
        break
      }
      case 'brazier': {
        for (const b of bowls) b.put(x, y, z, p.id, 1.2, 1.2, 1.2)
        kit.block.put(x, y, z + 1, 0, 0.75, 0.05, 0.45, DARK)
        for (let i = 0; i <= mark; i++) kit.ball.put(x + (i - mark / 2) * 0.22, y + 0.08, z + 1, 0, 0.085, 0.07, 0.085, on ? LIT : GOLD)
        if (on) {
          // about to gutter: the flame shrinks and stutters
          const size = rite.solved ? 0.75 : 0.3 + 0.55 * glow * (glow < 1 ? 0.8 + 0.2 * Math.sin(t * 23 + p.id) : 1)
          kit.fire(x, y + 0.35, z, t, size, p.id * 20)
          if (!rite.solved) ring(x, y + 0.05, z, 0.95, 0xffa040, glow)
        } else puff(x, y + 0.3, z, 0.5, 0.18 + 0.08 * wave, 0xc04818)
        break
      }
      case 'anchor': {
        const lean = on ? 0.55 : 0
        kit.drum.put(x, y, z, 0, 0.55, 0.2, 0.55, 0x4c4640)
        kit.rod.put(x, y + 0.1, z, p.id * Q, 0.2, on ? 0.75 : 1.35, 0.2, IRON, 0, lean)
        if (on) {
          // snapped: links strewn about the foot
          for (let i = 0; i < 5; i++) kit.hoop.put(x + (hash(p.id * 9 + i) - 0.5) * 2, y + 0.06, z + (hash(p.id * 9 + i + 1) - 0.5) * 2, i, 0.15, 0.22, 1.5, IRON, Q)
          break
        }
        kit.hoop.put(x, y + 1.5, z, p.id * Q, 0.24, 0.24, 2, BRONZE)
        const c = dungeon.plan.rooms[rite.room],
          len = Math.hypot(c.x - x, c.z - z) || 1,
          dx = (c.x - x) / len,
          dz = (c.z - z) / len,
          yaw = Math.atan2(dx, dz)
        // the chain sags from its ring toward the captive middle of the room
        for (let i = 1; i <= 8; i++) {
          const d = i * 0.27
          kit.hoop.put(x + dx * d, y + Math.max(0.07, 1.45 - i * 0.2), z + dz * d, yaw + Q, 0.14, 0.19, 1.4, IRON, i % 2 ? Q : 0)
        }
        ring(x, y + 0.05, z, 0.95, TURQ, 0.45 + 0.25 * wave)
        puff(x, y + 1.5, z, 0.8, 0.35, TURQ)
        break
      }
    }
  }

  return {
    seal(x: number, y: number, z: number, ry: number, r: number) {
      discs.put(x, y, z, ry, r, r, 1)
    },
    blade(x: number, pivot: number, z: number, ry: number, swing: number, arm: number) {
      const ux = Math.cos(ry),
        uz = -Math.sin(ry),
        o = Math.sin(swing) * arm,
        y = pivot - Math.cos(swing) * arm
      blades.put(x + ux * o, y, z + uz * o, ry, 1, 1, 1, 0xffffff, 0, swing)
      kit.rod.put(x, pivot, z, ry, 0.07, arm - 0.15, 0.07, IRON, 0, swing + Math.PI)
      kit.drum.put(x + ux * o * 0.95, pivot - Math.cos(swing) * arm * 0.95, z + uz * o * 0.95, ry, 0.19, 0.3, 0.19, 0x8a6030, 0, swing)
    },
    draw(rite: RiteView | null, t: number) {
      water.visible = !!rite && rite.water > 0.005
      if (!rite) return
      for (const p of rite.parts) part(p, rite, t)
      // the light's path: a bright core inside a soft sheath
      if (rite.beam.length > 1) {
        const y = rite.parts[0].y + 1.25
        for (let i = 1; i < rite.beam.length; i++) {
          const a = rite.beam[i - 1],
            b = rite.beam[i]
          span(kit.beam, a.x, a.z, b.x, b.z, y, 0.07, 0xfff0b0, 1.8)
          span(kit.beam, a.x, a.z, b.x, b.z, y, 0.24, 0xffb030, 0.45)
          puff(b.x, y, b.z, 0.7 + 0.08 * Math.sin(t * 9 + i), 0.75, 0xffd070)
          for (let k = 0; k < 2; k++) {
            const u = cycle(t * 0.8 + k * 0.5 + i * 0.3)
            puff(a.x + (b.x - a.x) * u, y, a.z + (b.z - a.z) * u, 0.3, 0.6, 0xfff0c0)
          }
        }
      }
      if (water.visible) {
        const room = dungeon.plan.rooms[rite.room]
        water.position.set(room.x, room.h + 0.06 + rite.water * 1.35, room.z)
        water.scale.set(room.w, 1, room.d)
        ripple.offset.set(t * 0.021, t * 0.034)
      }
    },
    dispose() {
      water.removeFromParent()
    },
  }
}
