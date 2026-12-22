// The one language of danger: every telegraph in the world is this pooled mesh. A faint wash shows the whole shape,
// a fill grows to the deadline, a sand rim marks the edge. Colours stay under the bloom threshold.
import * as T from 'three'
import { outline, type Shape } from '../delve/hazards'
import type { Point } from '../world'

export type Height = (p: Point) => number
const MAX = 24000 // vertices: more than a rain volley and the traps together
const FILL = new T.Color(0xff5a2a)
const RIM = new T.Color(0xffd9a0)
const EDGE = 0.1 // rim width in metres
const KEY = 0.26 // a danger keyline under the rim, or the sand rim vanishes on white beach

export function telegraphs() {
  const position = new T.BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(T.DynamicDrawUsage),
    color = new T.BufferAttribute(new Float32Array(MAX * 4), 4).setUsage(T.DynamicDrawUsage),
    geometry = new T.BufferGeometry()
  geometry.setAttribute('position', position)
  geometry.setAttribute('color', color)
  geometry.setDrawRange(0, 0)
  const material = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  let n = 0,
    height: Height = () => 0,
    lift = 0.07
  const vert = (x: number, z: number, c: T.Color, a: number) => {
    if (n >= MAX) return
    position.setXYZ(n, x, height({ x, z }) + lift, z)
    color.setXYZW(n++, c.r, c.g, c.b, a)
  }
  const quad = (a: Point, b: Point, c: Point, d: Point, col: T.Color, alpha: number) => {
    vert(a.x, a.z, col, alpha)
    vert(b.x, b.z, col, alpha)
    vert(c.x, c.z, col, alpha)
    vert(a.x, a.z, col, alpha)
    vert(c.x, c.z, col, alpha)
    vert(d.x, d.z, col, alpha)
  }
  const mix = (a: Point, b: Point, k: number) => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k })
  // the ground between an apex and an edge, cut once on the way so it follows a slope
  const wedge = (s: Point, a: Point, b: Point, alpha: number) => {
    const p = mix(s, a, 0.5),
      q = mix(s, b, 0.5)
    vert(s.x, s.z, FILL, alpha)
    vert(p.x, p.z, FILL, alpha)
    vert(q.x, q.z, FILL, alpha)
    quad(p, a, b, q, FILL, alpha)
  }
  const line = (ring: Point[], width: number, col: T.Color, alpha: number) => {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        len = Math.hypot(b.x - a.x, b.z - a.z) || 1,
        ox = (-(b.z - a.z) / len) * (width / 2),
        oz = ((b.x - a.x) / len) * (width / 2)
      quad({ x: a.x + ox, z: a.z + oz }, { x: b.x + ox, z: b.z + oz }, { x: b.x - ox, z: b.z - oz }, { x: a.x - ox, z: a.z - oz }, col, alpha)
    }
  }
  const edge = (ring: Point[], alpha: number) => {
    lift = 0.08
    line(ring, KEY, FILL, alpha * 0.8)
    lift = 0.09
    line(ring, EDGE, RIM, alpha)
  }
  // a, b the near edge, c, d the far one: the fill runs down the length, never narrowing
  const strip = (a: Point, b: Point, c: Point, d: Point, fill: number, base: number, grow: number) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(d.x - a.x, d.z - a.z) / 2))
    for (let i = 0; i < steps; i++) {
      quad(mix(a, d, i / steps), mix(b, c, i / steps), mix(b, c, (i + 1) / steps), mix(a, d, (i + 1) / steps), FILL, base)
      if (!grow) continue
      lift = 0.075
      const from = (i / steps) * fill,
        to = ((i + 1) / steps) * fill
      quad(mix(a, d, from), mix(b, c, from), mix(b, c, to), mix(a, d, to), FILL, grow)
      lift = 0.07
    }
  }
  const ends: Point[] = []
  return {
    mesh,
    begin() {
      n = 0
    },
    /** `t` seconds since the shape was marked */
    add(s: Shape, t: number, ground: Height, strength = 1) {
      height = ground
      const o = outline(s, t),
        rim = o.rim,
        base = (o.live ? 0.3 : 0.1) * strength,
        grow = (o.live ? 0 : 0.24) * strength
      lift = 0.07
      if (o.hole) {
        for (let i = 0; i < rim.length; i++) {
          const j = (i + 1) % rim.length
          quad(o.hole[i], rim[i], rim[j], o.hole[j], FILL, base + grow * o.fill)
        }
        edge(o.hole, 0.9 * strength)
      } else if (s.kind === 'line' || s.kind === 'beam') {
        const [a, b, c, d] = rim
        strip(a, b, c, d, o.fill, base, grow)
      } else {
        // circle, pool, cone: fill scales out from the origin of the shape
        for (let i = 0; i < rim.length; i++) {
          const a = rim[i],
            b = rim[(i + 1) % rim.length]
          if (s.kind === 'cone' && (i === 0 || i === rim.length - 1)) continue // those wedges have no area
          wedge(s, a, b, base)
          if (grow) {
            lift = 0.075
            wedge(s, mix(s, a, o.fill), mix(s, b, o.fill), grow)
            lift = 0.07
          }
        }
      }
      edge(rim, 0.9 * strength)
    },
    /** A strip that is not a Shape (a trap's own bite): a, b the near edge, c, d the far one */
    lane(a: Point, b: Point, c: Point, d: Point, fill: number, live: boolean, ground: Height, strength = 1) {
      height = ground
      lift = 0.07
      strip(a, b, c, d, fill, (live ? 0.3 : 0.1) * strength, (live ? 0 : 0.24) * strength)
      ends[0] = a
      ends[1] = b
      ends[2] = c
      ends[3] = d
      edge(ends, 0.9 * strength)
    },
    end() {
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
