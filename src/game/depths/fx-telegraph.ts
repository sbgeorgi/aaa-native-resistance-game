// The one language of danger: every telegraph in the world is this pooled mesh. A broken ember wash that lives at the
// edge and fades out inward, so the painted floor stays the picture, inside a thin orange-red rim on a dark keyline
// (the keyline is what keeps it readable on salt, beach, lava and gold inlay alike). One bright front runs to the
// deadline with a faint trail behind it. Shapes are collected and drawn at end(): the most urgent first, later discs
// of a volley as a faint outline, no fill or rim twice over.
import * as T from 'three'
import { outline, type Outline, type Shape } from '../delve/hazards'
import type { Point } from '../world'

export type Height = (p: Point) => number
const MAX = 24000 // vertices: more than a rain volley and the traps together
const FILL = new T.Color(0xb8260a)
const RIM = new T.Color(0xff5a1e)
const FRONT = new T.Color(0xff8a3c)
const DARK = new T.Color(0x1c0300)
const EDGE = 0.048 // rim width in metres
const KEY = 0.12
const NEXT = 3 // pending discs shown in full; the rest wait as a faint outline

type Mark = {
  o: Outline
  disc: boolean
  centre: Point | null // circle, pool, cone: what the fill grows from
  cone: boolean
  r: number
  left: number // seconds to the bite, 0 while it bites
  ground: Height
  strength: number
  full: boolean
}

/** Even-odd point in polygon */
function within(poly: Point[], x: number, z: number) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j]
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside
  }
  return inside
}
const covers = (m: Mark, x: number, z: number) =>
  m.disc ? Math.hypot(x - m.centre!.x, z - m.centre!.z) < m.r - 0.06 : within(m.o.rim, x, z) && !(m.o.hole && within(m.o.hole, x, z))

export function telegraphs() {
  const position = new T.BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(T.DynamicDrawUsage),
    color = new T.BufferAttribute(new Float32Array(MAX * 4), 4).setUsage(T.DynamicDrawUsage),
    geometry = new T.BufferGeometry()
  geometry.setAttribute('position', position)
  geometry.setAttribute('color', color)
  geometry.setDrawRange(0, 0)
  const material = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
  // brush the washes (not the rim or the front, which stay solid): two octaves of noise pinned to the ground
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec2 vAt;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz;')
    shader.fragmentShader =
      `varying vec2 vAt;
      float dab(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        vec4 h = fract(sin(vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec2(1.0, 57.0))) * 43758.5453);
        return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
      }
      ` + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (vColor.a < 0.6) diffuseColor.a *= 0.12 + 1.75 * smoothstep(0.25, 0.8, 0.65 * dab(vAt * 1.7) + 0.35 * dab(vAt * 5.3));')
  }
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  let n = 0,
    height: Height = () => 0,
    lift = 0.07
  const marks: Mark[] = []
  const vert = (x: number, z: number, c: T.Color, a: number) => {
    if (n >= MAX) return
    position.setXYZ(n, x, height({ x, z }) + lift, z)
    color.setXYZW(n++, c.r, c.g, c.b, a)
  }
  // a, d take `alpha`, b, c take `far`
  const quad = (a: Point, b: Point, c: Point, d: Point, col: T.Color, alpha: number, far = alpha) => {
    vert(a.x, a.z, col, alpha)
    vert(b.x, b.z, col, far)
    vert(c.x, c.z, col, far)
    vert(a.x, a.z, col, alpha)
    vert(c.x, c.z, col, far)
    vert(d.x, d.z, col, alpha)
  }
  const mix = (a: Point, b: Point, k: number) => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k })
  const seg = (a: Point, b: Point, width: number, col: T.Color, alpha: number) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1,
      ox = (-(b.z - a.z) / len) * (width / 2),
      oz = ((b.x - a.x) / len) * (width / 2)
    quad({ x: a.x + ox, z: a.z + oz }, { x: b.x + ox, z: b.z + oz }, { x: b.x - ox, z: b.z - oz }, { x: a.x - ox, z: a.z - oz }, col, alpha)
  }
  /** A line on the ground, left out where another danger area that bites no later already covers it */
  const stroke = (a: Point, b: Point, width: number, col: T.Color, alpha: number, self: Mark) => {
    const pieces = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.6))
    for (let i = 0; i < pieces; i++) {
      const from = mix(a, b, i / pieces),
        to = mix(a, b, (i + 1) / pieces),
        x = (from.x + to.x) / 2,
        z = (from.z + to.z) / 2
      if (marks.some((m) => m !== self && m.full && m.left <= self.left + 0.3 && covers(m, x, z))) continue
      seg(from, to, width, col, alpha)
    }
  }
  /** A cell of fill, dropped where a more urgent area (drawn before it) already lies: the wash never stacks */
  const cell = (a: Point, b: Point, c: Point, d: Point, alpha: number, far: number, at: number) => {
    const x = (a.x + b.x + c.x + d.x) / 4,
      z = (a.z + b.z + c.z + d.z) / 4
    for (let i = 0; i < at; i++) if (marks[i].full && covers(marks[i], x, z)) return
    quad(a, b, c, d, FILL, alpha, far)
  }
  const draw = (m: Mark, at: number) => {
    const { o, strength, centre } = m,
      rim = o.rim,
      count = rim.length
    height = m.ground
    // the closing segments of a cone have no area
    const sector = (i: number) => !m.cone || (i > 0 && i < count - 1)
    if (!m.full) {
      lift = 0.085
      for (let i = 0; i < count; i++) if (sector(i)) stroke(rim[i], rim[(i + 1) % count], 0.05, RIM, 0.45 * strength, m)
      return
    }
    // the wash in the middle, at the boundary, and behind the running front
    const base = (o.live ? 0.08 : 0.025) * strength,
      edge = (o.live ? 0.25 : 0.135) * strength,
      grow = (o.live ? 0 : 0.09) * strength,
      fill = o.fill
    lift = 0.07
    if (o.hole) {
      const hole = o.hole
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count,
          a = mix(hole[i], rim[i], 0.5),
          b = mix(hole[j], rim[j], 0.5),
          k = base + grow * fill
        cell(hole[i], a, b, hole[j], edge * 0.8, k, at)
        cell(a, rim[i], rim[j], b, k, edge, at)
      }
    } else if (centre) {
      for (let i = 0; i < count; i++) {
        if (!sector(i)) continue
        const a = rim[i],
          b = rim[(i + 1) % count]
        for (const [reach, alpha, up] of [[1, base, 0.07], [fill, grow, 0.075]] as const) {
          if (!alpha || reach < 0.02) continue
          lift = up
          for (let k = 0; k < 4; k++) {
            const u = (k / 4) * reach,
              v = ((k + 1) / 4) * reach
            cell(mix(centre, a, u), mix(centre, a, v), mix(centre, b, v), mix(centre, b, u), alpha * (k / 4) ** 2, alpha * ((k + 1) / 4) ** 2, at)
          }
        }
        // a glow banked against the inside of the edge: it carries the shape, the middle stays floor
        const inner = 1 - Math.min(0.3, 0.8 / m.r)
        lift = 0.078
        cell(mix(centre, a, inner), a, b, mix(centre, b, inner), 0, edge, at)
      }
    } else {
      // a, b the near edge, c, d the far one
      const [a, b, c, d] = rim,
        steps = Math.max(1, Math.ceil(Math.hypot(d.x - a.x, d.z - a.z) / 0.8))
      for (const [reach, alpha, up] of [[1, base, 0.07], [fill, grow, 0.075]] as const) {
        if (!alpha || reach < 0.02) continue
        lift = up
        for (let i = 0; i < steps; i++) {
          const u = (i / steps) * reach,
            v = ((i + 1) / steps) * reach,
            l = mix(a, d, u),
            r = mix(b, c, u),
            L = mix(a, d, v),
            R = mix(b, c, v),
            // the trail thickens toward the front; the standing wash is even along the lane
            trail = up > 0.07 ? ((i + 1) / steps) ** 2 : 1,
            side = up > 0.07 ? alpha * trail : edge,
            mid = up > 0.07 ? alpha * trail * 0.5 : base
          // heaviest along the two sides, thin down the middle
          cell(l, mix(l, r, 0.4), mix(L, R, 0.4), L, side, mid * 0.5, at)
          cell(mix(l, r, 0.4), mix(l, r, 0.6), mix(L, R, 0.6), mix(L, R, 0.4), mid * 0.5, mid * 0.5, at)
          cell(mix(l, r, 0.6), r, R, mix(L, R, 0.6), mid * 0.5, side, at)
        }
      }
    }
    // the sweep: one bright front running to the deadline
    if (grow && !o.hole && fill > 0.05) {
      lift = 0.083
      if (centre) {
        for (let i = 0; i < count; i++) if (sector(i)) stroke(mix(centre, rim[i], fill), mix(centre, rim[(i + 1) % count], fill), 0.07, FRONT, 0.95 * strength, m)
      } else stroke(mix(rim[0], rim[3], fill), mix(rim[1], rim[2], fill), 0.09, FRONT, 0.95 * strength, m)
    }
    for (const ring of o.hole ? [rim, o.hole] : [rim]) {
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length
        lift = 0.08
        stroke(ring[i], ring[j], KEY, DARK, 0.65 * strength, m)
        lift = 0.09
        stroke(ring[i], ring[j], EDGE, RIM, 0.98 * strength, m)
      }
    }
  }
  const push = (o: Outline, left: number, ground: Height, strength: number, centre: Point | null = null, r = 0, disc = false, cone = false) =>
    marks.push({ o, left, ground, strength, centre, r, disc, cone, full: true })
  return {
    mesh,
    begin() {
      n = 0
      marks.length = 0
    },
    /** `t` seconds since the shape was marked */
    add(s: Shape, t: number, ground: Height, strength = 1) {
      const o = outline(s, t),
        disc = s.kind === 'circle' || s.kind === 'pool'
      push(o, o.live ? 0 : Math.max(0, s.arm - t), ground, strength, disc || s.kind === 'cone' ? { x: s.x, z: s.z } : null, s.r, disc, s.kind === 'cone')
    },
    /** A strip that is not a Shape (a trap's own bite): a, b the near edge, c, d the far one */
    lane(a: Point, b: Point, c: Point, d: Point, fill: number, live: boolean, ground: Height, strength = 1) {
      // copied: the caller reuses its points
      push({ rim: [{ ...a }, { ...b }, { ...c }, { ...d }], fill, live }, live ? 0 : 1 - fill, ground, strength)
    },
    end() {
      marks.sort((a, b) => a.left - b.left)
      // of the discs still to come, the next few in full, with any that bite in the same instant
      let shown = 0,
        last = 0
      for (const m of marks) {
        if (!m.disc || m.o.live) continue
        m.full = shown < NEXT || m.left <= last + 0.05 || m.left < 0.45
        if (m.full) {
          shown++
          last = m.left
        }
      }
      marks.forEach(draw)
      geometry.setDrawRange(0, n)
      mesh.visible = n > 0
      position.needsUpdate = color.needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      material.dispose()
      mesh.removeFromParent()
    },
  }
}
export type Telegraphs = ReturnType<typeof telegraphs>
