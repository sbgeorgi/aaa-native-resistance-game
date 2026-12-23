// The eight rites' parts, drawn from RiteView alone (on, glow, mark), plus the two shapes they share with fx.ts.
// Each is carved temple stone or forged bronze; what a part's state says is written in the inlay that lights.
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Dungeon } from '../dungeon'
import type { DepthAssets } from './assets'
import type { RitePart, RiteView } from '../delve/view'
import { fieldLit, glow as ambient } from './light'
import { BRONZE, GOLD, IRON, TURQ, cycle, hash, type Kit } from './fx'

const Q = Math.PI / 2
const TAU = Math.PI * 2
const NOTES = [0xffc040, 0x30e0c0, 0xa878ff, 0x90e060]
const LIT = 0xfff0b8
const EMBER = 0x7a5a26 // inlay that waits
const SHELL = 0xb8ac90
const STONE = 0xc4bcb0
const WOOD = 0x6a4426

export function riteFx(kit: Kit, depth: DepthAssets, dungeon: Dungeon) {
  const { own, pool, inlay, glyphs } = kit

  // the bronze crescent: a half disc below the arm, hollowed from above
  const shape = new T.Shape()
  shape.absarc(0, 0, 1.35, Math.PI, Math.PI * 2, false)
  shape.quadraticCurveTo(0, -0.62, -1.35, 0)
  const crescent = own(new T.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.06, bevelSegments: 1, curveSegments: kit.low ? 10 : 20 }).translate(0, 0.25, -0.07).scale(0.68, 0.8, 1))
  // its own bronze: dithered away as it swings between the lens and the hero
  const worn = own(kit.forged.clone())
  const prior = worn.onBeforeCompile
  worn.onBeforeCompile = (shader, gl) => {
    prior.call(worn, shader, gl)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      if (fract(52.983 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) > max(.22, smoothstep(3.5, 7., vViewPosition.z))) discard;`,
    )
  }
  const blades = pool(crescent, worn, 16)
  // the honed edge along the belly; the swing's trail is short strokes on the path behind the blade, never across its face
  const arc = own(new T.TorusGeometry(1.35, 0.055, 4, kit.low ? 16 : 28, Math.PI).rotateZ(Math.PI).translate(0, 0.25, 0).scale(0.68, 0.8, 3))
  const edges = pool(arc, worn, 16),
    trails = pool(own(new T.PlaneGeometry(1, 1)), kit.ring.mesh.material as T.Material, 192)
  // the sluice wheel: two rims, eight turned spokes running out into grips, a boss at the hub
  const spokes = [
    new T.TorusGeometry(0.6, 0.085, 8, kit.low ? 20 : 32),
    new T.TorusGeometry(0.28, 0.04, 6, kit.low ? 14 : 24),
    new T.CylinderGeometry(0.17, 0.21, 0.24, 8).rotateX(Q),
    ...Array.from({ length: 8 }, (_, i) => new T.CylinderGeometry(0.035, 0.055, 0.66, 6).translate(0, 0.45, 0).rotateZ((i * TAU) / 8)),
    ...Array.from({ length: 8 }, (_, i) => new T.CylinderGeometry(0.07, 0.045, 0.17, 6).translate(0, 0.76, 0).rotateZ((i * TAU) / 8)),
  ]
  const wheels = pool(own(mergeGeometries(spokes)), kit.forged, 8)
  for (const g of spokes) g.dispose()
  // an arched standing stone, one unit wide, tall and deep
  const arch = new T.Shape()
  arch.moveTo(-0.5, 0)
  arch.lineTo(0.5, 0)
  arch.lineTo(0.42, 0.7)
  arch.quadraticCurveTo(0.38, 1, 0, 1)
  arch.quadraticCurveTo(-0.38, 1, -0.42, 0.7)
  const stele = pool(own(new T.ExtrudeGeometry(arch, { depth: 0.76, bevelThickness: 0.12, bevelSize: 0.05, bevelSegments: 1, curveSegments: kit.low ? 4 : 8 }).translate(0, 0, -0.38)), kit.stone, 8)
  // a heavy chain link, its long axis along z
  const links = pool(own(new T.TorusGeometry(1, 0.32, 5, kit.low ? 8 : 10).scale(1, 1.55, 1).rotateX(Q)), kit.forged, 96)

  // the scan's stones are near white: dulled to hearth ash, or the rite room reads as eight plates of cream
  const bowls = (depth.props['brazier-stone-ring'] ?? []).map((p) => {
    const ash = own(p.material.clone())
    if (ash instanceof T.MeshStandardMaterial) ash.color.multiply(new T.Color(0x8a7666))
    return pool(p.geometry, ash, 8, kit.unit(p))
  })

  // the sluice's flood: its own ripple map so scrolling it moves nobody else's floor
  const ripple = depth.floor.normalMap.clone()
  ripple.wrapS = ripple.wrapT = T.RepeatWrapping
  ripple.repeat.set(3, 3)
  own(ripple)
  // thin at your feet, deep toward the far wall, with light caught in the ripples and a pale lap against the stone
  const waterMat = own(new T.MeshStandardMaterial({ color: 0x1c6a6c, emissive: 0x062422, normalMap: ripple, normalScale: new T.Vector2(0.6, 0.6), roughness: 0.08, metalness: 0.25, transparent: true, depthWrite: false }))
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uNow = ambient.uNow
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPool;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPool = uv;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPool; uniform float uNow;').replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
      vec2 wa = texture2D(normalMap, vNormalMapUv * .7 + vec2(uNow * .011, -uNow * .017)).xy, wb = texture2D(normalMap, vNormalMapUv * 1.3 - vec2(uNow * .019, uNow * .007)).xy;
      float caustic = pow(1. - clamp(length(wa + wb - 1.) * 4., 0., 1.), 5.);
      float graze = pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.);
      vec2 rim = abs(vPool - .5) * 2.;
      float lap = smoothstep(.93, 1., max(rim.x, rim.y) + (wa.x - .5) * .09);
      gl_FragColor.rgb += vec3(.3, .75, .68) * (caustic * .16 + graze * .12) + vec3(.6, .85, .8) * lap * .1;
      gl_FragColor.a = mix(.42, .84, graze) + lap * .06;`,
    )
  }
  const water = new T.Mesh(own(new T.PlaneGeometry(1, 1).rotateX(-Q)), waterMat)
  water.visible = false
  water.renderOrder = 2
  kit.root.add(water)

  /** a light-pool ring hovering on the floor */
  const ring = (x: number, y: number, z: number, r: number, color: number, gain = 1) => kit.ring.put(x, y, z, 0, r, 1, r, color, 0, 0, gain)
  const puff = (x: number, y: number, z: number, size: number, alpha: number, color: number) => kit.glow.put(x, y, z, 0, size, alpha, 1, color)
  /** a carved disc on the floor */
  const dial = (x: number, y: number, z: number, r: number, h: number, color = STONE) => kit.puck.put(x, y, z, 0, r, h, r, color)
  const sun = (x: number, y: number, z: number, r: number, color: number, gain = 1) => inlay.sun.put(x, y, z, 0, r, 1, r, color, 0, 0, gain)
  /** `n` shell stars set in a small circle: the number carved on a part */
  const stars = (x: number, y: number, z: number, n: number, r: number, size: number, color: number, gain = 1) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU
      inlay.star.put(x + (n > 1 ? Math.sin(a) * r : 0), y, z - (n > 1 ? Math.cos(a) * r : 0), 0, size, 1, size, color, 0, 0, gain)
    }
  }
  /** sixteen cut channels round a part, lit as far as `full` says */
  const gauge = (x: number, y: number, z: number, r: number, full: number, color: number) => {
    for (let i = 0; i < 16; i++) {
      const a = Math.PI + (i / 16) * TAU,
        lit = i < full * 16
      inlay.mark.put(x + Math.sin(a) * r, y, z + Math.cos(a) * r, a, r * 0.26, 1, 0.13, lit ? color : 0x3c3020, 0, 0, lit ? 1.7 : 1)
    }
  }
  /** a standing column of soft light */
  const column = (x: number, y: number, z: number, r: number, h: number, color: number, gain: number) => kit.ray.put(x, y + h / 2, z, 0, r, r, h, color, -Q, 0, gain)

  // the moment a rite gives way: one surge of light from every part and two rings running out to the walls
  let seen: RiteView | null = null,
    was = false,
    burst = -9,
    near: RitePart | undefined // the lever the hero stands at
  /** 1 as the rite gives way, down to 0 a second or two later */
  const flare = (t: number) => Math.max(0, 1 - Math.max(0, t - burst - 0.8) / 1.2)

  function part(p: RitePart, rite: RiteView, t: number) {
    const { x, y, z, on, glow } = p,
      // rite yaws are world yaws (0 = north, -z); three turns the other way round
      face = Math.PI - p.yaw,
      mark = p.mark ?? 0,
      wave = Math.sin(t * 3 + p.id * 1.7),
      sx = Math.sin(face),
      sz = Math.cos(face),
      c = dungeon.plan.rooms[rite.room],
      // toward the middle of the room, where the standing parts turn their carved side
      home = Math.atan2(c.x - x, c.z - z),
      hx = Math.sin(home),
      hz = Math.cos(home)
    switch (p.kind) {
      case 'source': {
        kit.foot.put(x, y, z, 0, 0.6, 0.95, 0.6, STONE)
        glyphs.sun.put(x + sx * 0.37, y + 0.45, z + sz * 0.37, face, 0.42, 0.42, 0.1)
        kit.frame.put(x, y + 1.25, z, face, 0.42, 0.42, 0.26, GOLD)
        kit.ball.put(x, y + 1.25, z, t, 0.21, 0.21, 0.21, LIT, 0, 0, 1.8)
        puff(x, y + 1.25, z, 1.1 + wave * 0.1, 0.75, 0xffc860)
        break
      }
      case 'mirror': {
        // the floor: a sun seal under the foot, and the way this mirror should face cut out from it
        dial(x, y, z, 0.62, 0.07)
        const want = Math.PI - (Math.PI / 4 + mark * Q),
          nx = Math.sin(want),
          nz = Math.cos(want)
        kit.cut.put(x + nx * 1.12, y - 0.05, z + nz * 1.12, want, 0.6, 0.095, 1.18, 0x7c746a)
        inlay.aim.put(x + nx * 0.6, y + 0.055, z + nz * 0.6, want, 1.1, 1, 1.05, on ? LIT : 0xd8a038, 0, 0, on ? 1.8 : 0.85)
        kit.foot.put(x, y, z, 0, 0.36, 0.6, 0.36, STONE)
        // the bronze yoke and the carved sun frame round a polished face
        kit.forge.put(x, y + 0.56, z, face, 1.28, 0.1, 0.16, BRONZE)
        for (const s of [-0.62, 0.62]) {
          kit.forge.put(x + sz * s, y + 0.6, z - sx * s, face, 0.09, 0.72, 0.12, BRONZE)
          kit.ball.put(x + sz * s, y + 1.3, z - sx * s, 0, 0.09, 0.09, 0.09, on ? GOLD : BRONZE)
        }
        kit.frame.put(x, y + 1.25, z, face, 0.52, 0.52, 0.2, on ? GOLD : BRONZE, 0, 0, on ? 1.35 : 1)
        kit.puck.put(x - sx * 0.04, y + 1.25, z - sz * 0.04, face, 0.45, 0.08, 0.45, on ? 0xffe4a0 : 0x8a7468, Q, 0, on ? 2.2 : 1)
        for (const s of [-1, 1]) inlay.sun.put(x + sx * 0.055 * s, y + 1.25, z + sz * 0.055 * s, face, 0.4, 1, 0.4, on ? LIT : EMBER, -Q, 0, on ? 1.5 : 1)
        if (on) puff(x, y + 1.25, z, 0.9, 0.4, 0xffd070)
        break
      }
      case 'target': {
        dial(x, y, z, 1.62, 0.07, 0x8c8478)
        dial(x, y + 0.02, z, 1.18, 0.13, on ? 0xfff0c8 : STONE)
        sun(x, y + 0.155, z, 1.14, on ? LIT : EMBER, on ? 1.9 : 1)
        sun(x, y + 0.075, z, 1.56, on ? GOLD : 0x4a3a20, on ? 1.4 : 1)
        for (let i = 0; i < 4; i++) {
          const a = Math.PI / 4 + i * Q
          kit.cut.put(x + Math.sin(a) * 1.55, y, z + Math.cos(a) * 1.55, a, 0.3, 0.36, 0.3, STONE)
          inlay.star.put(x + Math.sin(a) * 1.55, y + 0.365, z + Math.cos(a) * 1.55, a, 0.11, 1, 0.11, on ? LIT : EMBER, 0, 0, on ? 1.8 : 1)
        }
        if (!on) break
        column(x, y, z, 0.7, 3.4, 0xffb840, 0.08 + 0.22 * flare(t))
        column(x, y, z, 0.2, 3.8, LIT, 0.12 + 0.3 * flare(t))
        puff(x, y + 1.1, z, 1.6, 0.14 + 0.18 * flare(t), 0xffc040)
        break
      }
      case 'wheel': {
        const turning = !on && glow > 0,
          bx = x - sx * 0.36,
          bz = z - sz * 0.36
        dial(x, y - 0.01, z, 1.28, 0.045, 0x9a948a)
        gauge(x, y + 0.045, z, 1.05, on ? 1 : glow, on ? TURQ : GOLD)
        kit.cut.put(bx, y, bz, face, 0.86, 0.2, 0.62, STONE)
        kit.cut.put(bx, y, bz, face, 0.6, 1.5, 0.4, STONE)
        kit.cut.put(bx, y + 1.46, bz, face, 0.76, 0.17, 0.54, STONE)
        glyphs.waves.put(bx + sx * 0.2, y + 0.55, bz + sz * 0.2, face, 0.4, 0.4, 0.06)
        glyphs.turtle.put(bx + sx * 0.22, y + 1.82, bz + sz * 0.22, face, 0.42, 0.42, 0.14)
        wheels.put(x, y + 1.2, z, face, 0.98, 0.98, 1, on ? GOLD : BRONZE, 0, turning ? -glow * 9 : on ? 0.4 : 0)
        inlay.sun.put(x + sx * 0.14, y + 1.2, z + sz * 0.14, face, 0.15, 1, 0.15, on ? TURQ : EMBER, -Q, 0, on ? 2 : 1)
        if (on) puff(x, y + 1.82, z, 0.8, 0.4, TURQ)
        break
      }
      case 'lever': {
        const tilt = on ? 0.65 : -0.65,
          loom = z - 0.75,
          high = on ? 2.55 : 0.5
        kit.cut.put(x, y, z, 0, 0.66, 0.34, 0.98, STONE)
        glyphs.fret.put(x, y + 0.17, z + 0.48, 0, 0.27, 0.27, 0.05)
        kit.forge.put(x, y + 0.33, z, 0, 0.17, 0.035, 0.74, BRONZE)
        kit.rod.put(x, y + 0.3, z, 0, 0.055, 1, 0.055, WOOD, -tilt)
        kit.ball.put(x, y + 0.3 + Math.cos(tilt) * 1.02, z - Math.sin(tilt) * 1.02, 0, 0.14, 0.14, 0.14, on ? GOLD : BRONZE)
        // its thread on the loom behind: turned posts, a carved crossbar, the weight raised when the lever is up
        for (const s of [-0.4, 0.4]) {
          kit.cut.put(x + s, y, loom, 0, 0.3, 0.28, 0.34, STONE)
          kit.drum.put(x + s, y + 0.2, loom, 0, 0.075, 2.72, 0.075, WOOD)
          for (const h of [0.34, 1.5, 2.74]) kit.hoop.put(x + s, y + h, loom, 0, 0.095, 0.095, 1.4, BRONZE, Q)
        }
        kit.block.put(x, y + 2.84, loom, 0, 1.08, 0.17, 0.2, WOOD)
        kit.forge.put(x, y + 3, loom, 0, 1.16, 0.06, 0.24, BRONZE)
        glyphs.turtle.put(x, y + 2.93, loom + 0.1, 0, 0.22, 0.22, 0.06)
        if (on) {
          // taut: one thick bright cord from the foot to the raised weight
          kit.rod.put(x, y + 0.2, loom, 0, 0.07, high - 0.2, 0.07, GOLD)
          kit.beam.put(x, y + 0.2, loom, 0, 0.16, high - 0.2, 0.16, 0xffb840, 0, 0, 0.6)
        } else {
          // slack: a dim rope kinked from side to side and tied in two fat knots
          const kinks = [0, 0.2, -0.2, 0.2, -0.2, 0]
          for (let i = 0; i < 5; i++) {
            const dx = kinks[i + 1] - kinks[i]
            kit.drum.put(x + kinks[i], y + 0.2 + i * 0.46, loom, 0, 0.065, Math.hypot(dx, 0.46), 0.065, 0x9a6a3c, 0, -Math.atan2(dx, 0.46))
          }
          for (const i of [2, 3]) kit.ball.put(x + kinks[i], y + 0.2 + i * 0.46, loom, i, 0.15, 0.13, 0.15, 0x7a4a2a)
        }
        kit.cut.put(x, y + high, loom, 0, 0.6, 0.2, 0.22, on ? 0xffe0a0 : STONE)
        inlay.star.put(x, y + high + 0.1, loom + 0.12, 0, 0.1, 1, 0.1, on ? LIT : EMBER, -Q, 0, on ? 2 : 1)
        // at a lever: the threads it would flip (its own and its neighbours') answer
        if (near && !rite.solved && Math.abs(near.id - p.id) <= 1) {
          const beat = 0.5 + 0.5 * Math.sin(t * 6)
          for (const s of [-0.22, 0.22]) kit.beam.put(x + s, y + 0.2, loom + 0.03, 0, 0.035, 2.6, 0.035, TURQ, 0, 0, 0.7 + 0.8 * beat)
          sun(x, y + 0.36, z, 0.46 + 0.06 * beat, TURQ, 1 + beat)
        }
        // the knot: a lever still to pull
        if (mark && !rite.solved) {
          sun(x, y + 0.36, z + 0.3, 0.2, TURQ, 1.5 + 0.4 * wave)
          puff(x, y + 0.45, z + 0.3, 0.6, 0.35 + 0.15 * wave, TURQ)
        }
        break
      }
      case 'stone': {
        const color = NOTES[mark % 4],
          lit = 0.45 + glow * 1.7
        dial(x, y, z, 0.7, 0.09)
        kit.foot.put(x, y, z, 0, 0.5, 0.28, 0.5, STONE)
        stele.put(x, y + 0.2, z, home, 0.9, 1.75, 0.38, STONE)
        for (const s of [-1, 1]) {
          const f = home + (s < 0 ? Math.PI : 0)
          inlay.spiral.put(x + hx * s * 0.215, y + 1.38, z + hz * s * 0.215, f, 0.28, 0.28, 1, color, 0, 0, lit)
          glyphs.turtle.put(x + hx * s * 0.19, y + 0.68, z + hz * s * 0.19, f, 0.46, 0.46, 0.07)
        }
        sun(x, y + 0.095, z, 0.92, color, 0.4 + glow * 1.2)
        if (glow <= 0.01) break
        // the note: a flash, a column and a ring of sound running outward
        puff(x, y + 1.38, z, 1.1 + glow * 1.3, glow * 0.75, color)
        column(x, y, z, 0.55, 3.4, color, glow * 0.7)
        ring(x, y + 0.12, z, 0.9 + (1 - glow) * 1.7, color, glow * 1.6)
        ring(x, y + 1.38, z, 0.35 + (1 - glow) * 0.9, color, glow)
        break
      }
      case 'plate': {
        const down = on || glow > 0,
          h = down ? 0.07 : 0.13,
          top = y + h + 0.004
        dial(x, y - 0.01, z, 0.94, 0.04, 0x6c665c)
        dial(x, y, z, 0.76, h, on ? 0xf0d8a0 : STONE)
        kit.hoop.put(x, y + h - 0.02, z, 0, 0.79, 0.79, 0.8, on ? GOLD : BRONZE, Q)
        stars(x, top, z, mark + 1, 0.36, 0.14, on || glow ? LIT : SHELL, on ? 1.9 : glow ? 1.5 : 0.8)
        if (down) sun(x, top, z, 0.72, glow ? TURQ : GOLD, 1.5)
        if (on) puff(x, top + 0.4, z, 0.9, 0.22, 0xffd070)
        break
      }
      case 'circle': {
        dial(x, y - 0.01, z, 2.45, 0.045, on ? 0xd8c49c : 0xa8a096)
        kit.hoop.put(x, y + 0.03, z, 0, 2.1, 2.1, 0.6, on ? GOLD : BRONZE, Q)
        sun(x, y + 0.042, z, 2, on ? GOLD : TURQ, on ? 1.5 : glow ? 0.5 + glow : 0.28)
        stars(x, y + 0.042, z, mark + 1, 0.46, 0.16, on || glow ? LIT : SHELL, on ? 1.8 : 0.8)
        gauge(x, y + 0.042, z, 2.3, on ? 1 : glow, on ? GOLD : TURQ)
        if (!on && !glow) break
        column(x, y, z, 2.05, on ? 2.2 : 0.4 + glow * 1.6, on ? 0xffb840 : TURQ, on ? 0.16 : 0.14)
        for (let i = 0; i < (kit.low ? 7 : 16); i++) {
          const u = cycle(t * (on ? 0.3 : 0.6) + hash(p.id * 50 + i)),
            a = hash(p.id * 50 + i + 1) * TAU
          puff(x + Math.sin(a) * 2.1, y + u * (on ? 1.8 : 0.4 + glow * 1.6), z + Math.cos(a) * 2.1, 0.14, Math.sin(u * Math.PI), on ? GOLD : TURQ)
        }
        break
      }
      case 'brazier': {
        dial(x, y - 0.01, z, 0.92, 0.07)
        kit.foot.put(x, y, z, 0, 0.56, 0.3, 0.56, STONE)
        for (const b of bowls) b.put(x, y + 0.26, z, p.id, 1.15, 1.15, 1.15)
        sun(x, y + 0.065, z, 0.86, on ? 0xffa040 : 0x4a2a18, on ? 0.6 + glow : 1)
        // the tablet that says which pair this hearth belongs to
        kit.cut.put(x, y - 0.02, z + 1.15, 0, 0.88, 0.11, 0.52, STONE)
        for (let i = 0; i <= mark; i++) inlay.star.put(x + (i - mark / 2) * 0.24, y + 0.093, z + 1.15, 0, 0.1, 1, 0.1, on ? LIT : 0xd89848, 0, 0, on ? 1.9 : 0.85)
        if (on) {
          // about to gutter: the flame shrinks and stutters
          const size = rite.solved ? 0.75 : 0.3 + 0.55 * glow * (glow < 1 ? 0.8 + 0.2 * Math.sin(t * 23 + p.id) : 1)
          kit.fire(x, y + 0.58, z, t, size, p.id * 20)
          if (!rite.solved) gauge(x, y + 0.068, z, 0.98, glow, 0xffa040)
        } else puff(x, y + 0.6, z, 0.4, 0.2 + 0.08 * wave, 0xc04818)
        break
      }
      case 'anchor': {
        const lean = on ? 0.55 : 0
        dial(x, y - 0.01, z, 1.05, 0.06, 0x8a8278)
        sun(x, y + 0.055, z, 1, on ? 0x4a4438 : TURQ, on ? 1 : 0.6 + 0.3 * wave)
        kit.cut.put(x, y, z, home, 0.82, 0.46, 0.82, 0x948a80)
        glyphs.face.put(x + hx * 0.4, y + 0.23, z + hz * 0.4, home, 0.36, 0.36, 0.08)
        kit.rod.put(x, y + 0.4, z, p.id * Q, 0.15, on ? 0.45 : 1.02, 0.15, IRON, 0, lean)
        if (on) {
          // snapped: links strewn about the foot
          for (let i = 0; i < 6; i++) links.put(x + (hash(p.id * 9 + i) - 0.5) * 2.2, y + 0.09, z + (hash(p.id * 9 + i + 1) - 0.5) * 2.2, i * 1.9, 0.12, 0.12, 0.12, 0x7a6c60)
          break
        }
        for (const h of [0.55, 1.3]) kit.hoop.put(x, y + h, z, 0, 0.19, 0.19, 1.3, BRONZE, Q)
        kit.hoop.put(x, y + 1.55, z, home + Q, 0.24, 0.24, 2.4, BRONZE)
        // the chain sags from its ring toward the captive middle of the room
        for (let i = 1; i <= 10; i++) {
          const d = i * 0.24,
            h = Math.max(0.09, 1.5 - i * 0.18)
          links.put(x + hx * d, y + h, z + hz * d, home, 0.11, 0.11, 0.11, 0x9a8a7a, h > 0.09 ? 0.64 : 0, i % 2 ? Q : 0)
        }
        puff(x, y + 1.55, z, 0.7, 0.3, TURQ)
        break
      }
    }
  }

  function celebrate(rite: RiteView, t: number) {
    const u = (t - burst) / 2.6
    if (u < 0 || u >= 1) return
    const room = dungeon.plan.rooms[rite.room],
      rise = 1 - (1 - Math.min(1, u * 3)) ** 3,
      fade = (1 - u) ** 2,
      reach = Math.min(room.w, room.d) / 2
    for (const p of rite.parts) {
      column(p.x, p.y, p.z, 0.25 + u * 0.3, 0.4 + rise * 3.2, 0xffc860, fade * 0.3)
      column(p.x, p.y, p.z, 0.07, 0.4 + rise * 4, LIT, fade * 0.55)
      puff(p.x, p.y + 1.3, p.z, 0.8 + u * 1.4, fade * 0.3, 0xffd070)
    }
    for (const lag of [0, 0.22]) {
      const v = (u - lag) / (1 - lag)
      const r = 0.6 + (1 - (1 - v) ** 3) * reach
      if (v > 0) kit.wave.put(room.x, room.h + 0.16 + lag, room.z, 0, r, 1, r, lag ? TURQ : 0xffd070, 0, 0, (1 - v) * 1.5)
    }
    for (let i = 0; i < (kit.low ? 24 : 70); i++) {
      const a = hash(i + 7) * TAU,
        d = Math.sqrt(hash(i + 19)) * reach
      puff(room.x + Math.sin(a) * d, room.h + 0.1 + u * (1.2 + hash(i + 31) * 3.2), room.z + Math.cos(a) * d, 0.11 + hash(i) * 0.1, Math.min(1, (1 - u) * 1.6) * Math.min(1, u * 6), i % 4 ? 0xffd878 : TURQ)
    }
  }

  return {
    seal(x: number, y: number, z: number, ry: number, r: number) {
      const nx = Math.sin(ry) * 0.05,
        nz = Math.cos(ry) * 0.05
      kit.puck.put(x - nx, y, z - nz, ry, r, 0.09, r, STONE, Q, 0, 2.2)
      // the passage behind is dim: the sun cut into the disc carries it
      inlay.sun.put(x + nx, y, z + nz, ry, r * 0.9, 1, r * 0.9, 0xd89848, -Q)
      inlay.spiral.put(x + nx, y, z + nz, ry, r * 0.42, r * 0.42, 1, 0xd89848)
    },
    /** `was`: the swing 0.18 s ago */
    blade(x: number, pivot: number, z: number, ry: number, swing: number, arm: number, was: number) {
      const ux = Math.cos(ry),
        uz = -Math.sin(ry),
        o = Math.sin(swing) * arm,
        y = pivot - Math.cos(swing) * arm,
        mid = o + Math.sin(swing) * 0.5
      blades.put(x + ux * o, y, z + uz * o, ry, 1, 1, 1, 0x6e4826, 0, swing)
      edges.put(x + ux * o, y, z + uz * o, ry, 1, 1, 1, 0xfff4dc, 0, swing, 2)
      const run = swing - was
      // out on the tip's path and lower down it: [drop below the hub, half the blade's width there]
      for (const [drop, half] of [[0.72, 0.6], [0.25, 0.95]]) {
        const r = arm + drop,
          from = swing - (Math.sign(run) * half) / r,
          step = run / 4
        for (let i = 0; i < 6 && Math.abs(run) > 0.04; i++) {
          const w = from - step * (i + 0.5)
          trails.put(x + ux * Math.sin(w) * r, pivot - Math.cos(w) * r, z + uz * Math.sin(w) * r, ry, Math.abs(step) * r, 0.05, 1, 0xffd9a0, 0, w, 0.3 * (1 - i / 6))
        }
      }
      for (const s of [-1, 1]) inlay.spiral.put(x + ux * mid + Math.sin(ry) * 0.15 * s, y - Math.cos(swing) * 0.5, z + uz * mid + Math.cos(ry) * 0.15 * s, ry + (s < 0 ? Math.PI : 0), 0.2, 0.2, 1, 0x5a3c18, 0, swing * s)
      // a thick shaft bound in bronze up to the beam, and its shadow sweeping the floor
      kit.rod.put(x, pivot, z, ry, 0.12, arm - 0.15, 0.12, 0x8a8078, 0, swing + Math.PI)
      for (const d of [0.7, 2, 3.3, arm - 0.55]) kit.drum.put(x + ux * Math.sin(swing) * d, pivot - Math.cos(swing) * d, z + uz * Math.sin(swing) * d, ry, 0.18, 0.16, 0.18, BRONZE, 0, swing + Math.PI)
      kit.drum.put(x + ux * o, pivot - arm - 0.93, z + uz * o, ry, 0.95, 0.008, 0.3, 0x030201)
    },
    draw(rite: RiteView | null, t: number, hero: { x: number; z: number }) {
      water.visible = !!rite && rite.water > 0.005
      if (!rite) return
      if (rite !== seen) {
        seen = rite
        was = rite.solved
        burst = -9
      } else if (rite.solved && !was) {
        was = true
        burst = t
      }
      near = rite.parts.find((p) => p.kind === 'lever' && Math.hypot(p.x - hero.x, p.z - hero.z) < 1.8)
      for (const p of rite.parts) part(p, rite, t)
      celebrate(rite, t)
      // the light's path: a white core inside two soft sheaths, motes running along it, a flare at every turn
      if (rite.beam.length > 1) {
        const y = rite.parts[0].y + 1.25
        for (let i = 1; i < rite.beam.length; i++) {
          const a = rite.beam[i - 1],
            b = rite.beam[i],
            len = Math.hypot(b.x - a.x, b.z - a.z),
            yaw = Math.atan2(b.x - a.x, b.z - a.z),
            x = (a.x + b.x) / 2,
            z = (a.z + b.z) / 2
          // full while it is being aimed; solved, it flares and settles to a thread of light
          const k = rite.solved ? 0.4 + 0.6 * flare(t) : 1
          kit.ray.put(x, y, z, yaw, 0.045, 0.045, len, LIT, 0, 0, 1.8 * k)
          kit.ray.put(x, y, z, yaw, 0.12, 0.12, len, 0xffc050, 0, 0, 0.55 * k)
          kit.ray.put(x, y, z, yaw, 0.26, 0.26, len, 0xff9020, 0, 0, 0.12 * k)
          puff(b.x, y, b.z, 0.45 + 0.08 * Math.sin(t * 9 + i), 0.45 * k, 0xffd070)
          for (let k = 0; k < 4; k++) {
            const u = cycle(t * 0.55 + k * 0.25 + i * 0.3)
            puff(a.x + (b.x - a.x) * u, y + Math.sin(t * 2.6 + k * 2 + i) * 0.11, a.z + (b.z - a.z) * u, 0.13, 0.85, 0xfff0c0)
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
