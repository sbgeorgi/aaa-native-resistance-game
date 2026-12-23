// 0.26 The beasts with no model file: land crab, cave bat, boa and the giant reef crab. One skinned mesh each (one draw), its geometry
// built once per kind, posed from the same CreaturePose as the GLB creatures so actors.ts pools and drives them alike.
// Model frame: -Z ahead, +X right, y up, the ground at 0
import * as T from 'three'
import { animRate, flash, leapLift, Motion, type Critter, type MotionIn } from './creature-anim'
import type { CreaturePose } from './creatures'

type V = [number, number, number]
type Skin = [number, number, number] // bone a, bone b, weight of b
type Paint = (sin: number, p: V, i: number) => T.Color

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (v: number) => {
  const k = clamp01(v)
  return k * k * (3 - 2 * k)
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k
// Deterministic speckle: the same hide every build
const noise = (p: V) => {
  const s = Math.sin(Math.floor(p[0] * 23) * 127.1 + Math.floor(p[1] * 23) * 311.7 + Math.floor(p[2] * 23) * 74.7) * 43758.5453
  return s - Math.floor(s)
}
const paintColor = new T.Color()
const flat = (hex: number): Paint => {
  const c = new T.Color(hex)
  return () => c
}
// Three tones by where the skin faces: back, flank, belly
const tones = (top: number, side: number, belly: number): Paint => {
  const a = new T.Color(top),
    b = new T.Color(side),
    c = new T.Color(belly)
  return (sin) => paintColor.copy(b).lerp(sin > 0 ? a : c, smooth((Math.abs(sin) - 0.1) / 0.6))
}

// One growing mesh: smooth tubes and balls, each vertex on one or two bones
class Hide {
  private pos: number[] = []
  private col: number[] = []
  private si: number[] = []
  private sw: number[] = []
  private idx: number[] = []
  joints: { at: V; parent: number }[] = [{ at: [0, 0, 0], parent: -1 }]
  joint(at: V, parent = 0) {
    return this.joints.push({ at, parent }) - 1
  }
  private vertex(p: V, c: T.Color, s: Skin) {
    this.pos.push(...p)
    this.col.push(c.r, c.g, c.b)
    this.si.push(s[0], s[1], 0, 0)
    this.sw.push(1 - s[2], s[2], 0, 0)
    return this.pos.length / 3 - 1
  }
  // A tube through `path` with [across, up] radii; an end closes where its radius is about 0
  loft(path: V[], radii: [number, number][], segs: number, paint: Paint, skin: number | ((i: number, p: V) => Skin)) {
    const first = this.pos.length / 3
    for (let i = 0; i < path.length; i++) {
      const a = path[Math.max(0, i - 1)],
        b = path[Math.min(path.length - 1, i + 1)],
        t = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(),
        side = new T.Vector3().crossVectors(t, new T.Vector3(0, 1, 0))
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
      side.normalize()
      const up = new T.Vector3().crossVectors(side, t)
      for (let j = 0; j < segs; j++) {
        const ang = (j / segs) * Math.PI * 2,
          x = Math.cos(ang) * radii[i][0],
          y = Math.sin(ang) * radii[i][1],
          p: V = [path[i][0] + side.x * x + up.x * y, path[i][1] + side.y * x + up.y * y, path[i][2] + side.z * x + up.z * y]
        this.vertex(p, paint(Math.sin(ang), p, i), typeof skin === 'number' ? [skin, 0, 0] : skin(i, p))
      }
    }
    for (let i = 0; i + 1 < path.length; i++)
      for (let j = 0; j < segs; j++) {
        const a = first + i * segs + j,
          b = first + i * segs + ((j + 1) % segs),
          c = a + segs,
          d = b + segs
        this.idx.push(a, c, b, b, c, d)
      }
  }
  // A smooth taper: points with one radius each
  limb(path: V[], r: number[], paint: Paint, bone: number, segs = 6) {
    this.loft(path, r.map((v) => [v, v]), segs, paint, bone)
  }
  ball(at: V, rx: number, ry: number, rz: number, paint: Paint, bone: number, rings = 6, segs = 8) {
    const path: V[] = [],
      radii: [number, number][] = []
    for (let i = 0; i <= rings; i++) {
      const a = (i / rings) * Math.PI,
        s = Math.sin(a) + 0.001
      path.push([at[0], at[1], at[2] - rz * Math.cos(a)])
      radii.push([rx * s, ry * s])
    }
    this.loft(path, radii, segs, paint, bone)
  }
  // A thin sheet: at(u, v) over a grid (the bat's wing), seen from both sides
  sheet(nu: number, nv: number, at: (u: number, v: number) => V, paint: (u: number, v: number) => T.Color, skin: (p: V) => Skin) {
    const first = this.pos.length / 3
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const p = at(i / nu, j / nv)
        this.vertex(p, paint(i / nu, j / nv), skin(p))
      }
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const a = first + i * (nv + 1) + j,
          c = a + nv + 1
        this.idx.push(a, a + 1, c, a + 1, c + 1, c)
      }
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3))
    g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.si, 4))
    g.setAttribute('skinWeight', new T.Float32BufferAttribute(this.sw, 4))
    g.setIndex(this.idx)
    g.computeVertexNormals()
    return g
  }
}

type Leg = { hip: number; knee: number; h: V; f: V; upper: T.Vector3; lower: T.Vector3; l1: number; l2: number; off: number }
type Claw = { arm: number; finger: number; side: number; big: boolean }
type Kind = {
  geo: T.BufferGeometry
  joints: { at: V; parent: number }[]
  size: number // model units -> m
  shadow: boolean // the swarm casts none: eight of them stay eight draws
  reach: [number, number, number] // bounds: centre y, centre z, radius (model units)
  legs: Leg[]
  claws: Claw[]
  spine: { bone: number; u: number; y: number }[]
  wings: { shoulder: number; wrist: number; side: number }[]
  shell: number
  jaw: number
  tongue: number
  side: number // how far a crab turns its flank to where it is going
}
const none = { legs: [], claws: [], spine: [], wings: [], shell: 0, jaw: 0, tongue: 0, side: 0 }
const vec = (a: V, b: V) => new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2])

const SHELL_Y = 0.19
function crab(giant: boolean): Kind {
  const h = new Hide(),
    shell = h.joint([0, SHELL_Y, 0]),
    top = giant ? 0x4f5a48 : 0x3d2a86,
    flank = giant ? 0x6f6c60 : 0x6650b8,
    belly = giant ? 0xb8ab8e : 0xe3d0bc,
    hide = tones(top, flank, belly),
    tip = flat(giant ? 0x34302a : 0xe0763c),
    moss = new T.Color(0x47702a),
    stone = new T.Color(0x8d897a),
    shellPaint: Paint = (sin, p, i) => {
      const c = hide(sin, p, i)
      if (giant) {
        const n = noise(p)
        if (sin > 0 && n > 0.62) c.lerp(moss, 0.85)
        else if (n < 0.2) c.lerp(stone, 0.6)
      } else if (sin > 0.2 && noise(p) > 0.8) c.offsetHSL(0.04, 0, 0.08)
      return c
    }
  // The carapace: wide dome, flat belly, a toothed front edge
  const rings = 12,
    path: V[] = [],
    radii: [number, number][] = []
  for (let i = 0; i <= rings; i++) {
    const a = (i / rings) * Math.PI,
      s = Math.sin(a) ** 0.75 + 0.004,
      teeth = i > 0 && i < 5 && i % 2 ? 1.1 : 1
    path.push([0, SHELL_Y + 0.012 * Math.sin(a), -0.175 * Math.cos(a) * (i < rings / 2 ? 0.95 : 1)])
    radii.push([0.245 * s * teeth * (1 - 0.18 * clamp01((i - 7) / 5)), 0.105 * s])
  }
  h.loft(path, radii, 18, (sin, p, i) => shellPaint(sin, p, i), shell)
  // Belly plate, so the underside reads pale when it flips
  h.ball([0, SHELL_Y - 0.055, 0.01], 0.15, 0.04, 0.12, flat(belly), shell, 5, 10)
  const eye = flat(0x0d0a12)
  for (const s of [-1, 1]) {
    h.limb([[s * 0.045, 0.24, -0.14], [s * 0.062, 0.3, -0.175], [s * 0.066, 0.325, -0.182]], [0.016, 0.012, 0.012], hide, shell, 5)
    h.ball([s * 0.067, 0.335, -0.185], 0.024, 0.024, 0.024, eye, shell, 4, 6)
  }
  if (giant)
    // Barnacles: little craters scattered on the back by the golden angle
    for (let n = 0; n < 16; n++) {
      const a = n * 2.39996,
        r = Math.sqrt((n + 0.5) / 16),
        x = Math.cos(a) * r * 0.19,
        z = Math.sin(a) * r * 0.13,
        y = SHELL_Y + 0.098 * Math.sqrt(Math.max(0, 1 - (x / 0.245) ** 2 - (z / 0.175) ** 2)),
        w = 0.014 + (n % 3) * 0.005
      h.limb([[x, y - 0.006, z], [x, y + w * 1.1, z], [x, y + w * 0.7, z]], [w * 1.3, w * 0.7, 0.001], (_s, _p, i) => paintColor.setHex([0x918a74, 0xe6dfc8, 0x2a231c][i]), shell, 7)
    }
  const claws: Claw[] = []
  for (const s of [-1, 1]) {
    const big = giant && s > 0,
      k = big ? 1.5 : giant ? 0.95 : 1,
      from: V = [s * 0.15, 0.17, -0.12],
      // every claw point scales about its shoulder, so the slamming claw is the same shape, larger
      at = (x: number, y: number, z: number): V => [from[0] + (s * x - from[0]) * k, from[1] + (y - from[1]) * k, from[2] + (z - from[2]) * k],
      arm = h.joint(from, shell),
      finger = h.joint(at(0.225, 0.215, -0.335), arm),
      paw = tones(giant ? 0x596250 : 0x5b41a8, giant ? 0x7d7766 : 0x8a74d4, belly)
    h.limb([from, at(0.265, 0.185, -0.2), at(0.265, 0.18, -0.265)], [0.032 * k, 0.04 * k, 0.03 * k], paw, arm, 7)
    h.loft(
      [at(0.27, 0.178, -0.245), at(0.255, 0.18, -0.295), at(0.22, 0.182, -0.35), at(0.19, 0.178, -0.385)],
      [[0.022 * k, 0.026 * k], [0.064 * k, 0.062 * k], [0.058 * k, 0.05 * k], [0.028 * k, 0.022 * k]],
      10, paw, arm,
    )
    h.limb([at(0.205, 0.16, -0.37), at(0.155, 0.152, -0.43), at(0.095, 0.166, -0.455)], [0.03 * k, 0.019 * k, 0.002], (_s, _p, i) => paw(i < 2 ? -0.5 : -1, [0, 0, 0], i), arm)
    h.limb([at(0.225, 0.215, -0.335), at(0.172, 0.235, -0.43), at(0.1, 0.19, -0.462)], [0.03 * k, 0.021 * k, 0.002], (sin, p, i) => (i === 2 ? tip(sin, p, i) : paw(sin, p, i)), finger)
    claws.push({ arm, finger, side: s, big })
  }
  const legs: Leg[] = []
  for (const s of [-1, 1])
    for (let n = 0; n < 4; n++) {
      const z = -0.055 + n * 0.055,
        root: V = [s * 0.19, 0.17, z],
        bend: V = [s * 0.355, 0.275, z + (n - 1.5) * 0.035],
        foot: V = [s * (0.47 - Math.abs(n - 1.5) * 0.02), 0, z + (n - 1.5) * 0.07],
        hip = h.joint(root, shell),
        knee = h.joint(bend, hip),
        mid: V = [mix(bend[0], foot[0], 0.55) + s * 0.012, mix(bend[1], foot[1], 0.5), mix(bend[2], foot[2], 0.55)]
      h.limb([root, [mix(root[0], bend[0], 0.6), mix(root[1], bend[1], 0.7), mix(root[2], bend[2], 0.6)], bend], [0.026, 0.028, 0.019], hide, hip)
      h.limb([bend, mid, foot], [0.022, 0.017, 0.002], (sin, p, i) => (i === 2 ? tip(sin, p, i) : hide(sin, p, i)), knee)
      legs.push({ hip, knee, h: root, f: foot, upper: vec(root, bend).normalize(), lower: vec(bend, foot).normalize(), l1: vec(root, bend).length(), l2: vec(bend, foot).length(), off: ((n + (s > 0 ? 1 : 0)) % 2) * 0.5 })
    }
  // 0.96 and 0.5 model units across the leg tips and claws
  return { ...none, geo: h.geometry(), joints: h.joints, size: giant ? 2.3 : 0.53, shadow: giant, reach: [0.2, 0, 0.8], legs, claws, shell, side: giant ? 0.45 : 1.35 }
}

function bat(): Kind {
  const h = new Hide(),
    body = h.joint([0, 0, 0]),
    fur = tones(0x2c2234, 0x4a3646, 0x8a6a66),
    skinDark = new T.Color(0x4a2a3a),
    rib = new T.Color(0x1d1118),
    bone = flat(0x2a1a24)
  h.loft([[0, 0.012, -0.07], [0, 0.005, -0.035], [0, -0.005, 0.035], [0, -0.012, 0.095], [0, -0.012, 0.145]],
    [[0.035, 0.035], [0.066, 0.062], [0.06, 0.056], [0.034, 0.03], [0.001, 0.001]], 10, fur, body)
  h.ball([0, 0.035, -0.098], 0.05, 0.046, 0.052, fur, body, 7, 10)
  const jaw = h.joint([0, 0.012, -0.11], body)
  h.limb([[0, 0.012, -0.105], [0, 0.006, -0.14], [0, 0.008, -0.162]], [0.022, 0.016, 0.002], flat(0x8c3240), jaw)
  for (const s of [-1, 1]) {
    h.loft([[s * 0.028, 0.063, -0.095], [s * 0.052, 0.118, -0.092], [s * 0.066, 0.165, -0.085]], [[0.026, 0.012], [0.019, 0.007], [0.001, 0.001]], 7, fur, body)
    h.ball([s * 0.026, 0.05, -0.14], 0.01, 0.01, 0.008, flat(0xffa23a), body, 4, 6)
    h.limb([[s * 0.012, 0.016, -0.143], [s * 0.012, -0.008, -0.146]], [0.006, 0.001], flat(0xf2ead8), body, 4)
  }
  const wings: Kind['wings'] = []
  // The wing's leading and trailing edge across the half span x
  const lead = (x: number) => (x < 0.24 ? mix(-0.055, -0.115, (x - 0.03) / 0.21) : mix(-0.115, 0.03, smooth((x - 0.24) / 0.26)))
  for (const s of [-1, 1]) {
    const shoulder = h.joint([s * 0.04, 0.015, -0.02], body),
      wrist = h.joint([s * 0.25, 0.015, -0.1], shoulder),
      weigh = (p: V): Skin => {
        const x = Math.abs(p[0])
        return x < 0.12 ? [body, shoulder, smooth((x - 0.03) / 0.07)] : [shoulder, wrist, smooth((x - 0.2) / 0.1)]
      }
    h.sheet(
      15, 4,
      (u, v) => {
        const x = 0.03 + 0.47 * u,
          // three scallops between the finger bones
          trail = mix(0.125, 0.05, u) - 0.05 * Math.abs(Math.sin(u * Math.PI * 3)) * (1 - u * 0.3) + 0.035
        return [s * x, 0.015 - 0.012 * v * Math.sin(u * Math.PI), mix(lead(x), u > 0.999 ? lead(x) : trail, v)]
      },
      (u, v) => paintColor.copy(skinDark).lerp(rib, Math.max(v < 0.1 ? 1 : 0, Math.round(u * 15) % 5 === 0 ? 0.75 : v * 0.3)),
      weigh,
    )
    h.limb([[s * 0.04, 0.018, -0.03], [s * 0.14, 0.022, -0.09], [s * 0.25, 0.02, -0.115]], [0.018, 0.012, 0.01], bone, shoulder, 5)
    h.limb([[s * 0.25, 0.02, -0.115], [s * 0.37, 0.018, -0.085], [s * 0.5, 0.015, 0.03]], [0.01, 0.007, 0.001], bone, wrist, 5)
    wings.push({ shoulder, wrist, side: s })
  }
  return { ...none, geo: h.geometry(), joints: h.joints, size: 0.7, shadow: false, reach: [0, 0, 0.75], wings, jaw }
}

const BOA_LEN = 3.5,
  BOA_FRONT = -0.85
// Half width along the body from the snout
const BOA_R: [number, number][] = [[0, 0.025], [0.04, 0.07], [0.13, 0.115], [0.2, 0.098], [0.3, 0.07], [0.55, 0.09], [1, 0.135], [1.6, 0.16], [2.3, 0.14], [2.9, 0.088], [3.3, 0.04], [3.5, 0.003]]
const boaRadius = (u: number) => {
  let i = 1
  while (i < BOA_R.length - 1 && BOA_R[i][0] < u) i++
  const [a, ra] = BOA_R[i - 1],
    [b, rb] = BOA_R[i]
  return mix(ra, rb, clamp01((u - a) / (b - a)))
}
// The head is flatter than the body; every ring rests its belly on the ground
const boaHigh = (u: number) => boaRadius(u) * (u < 0.26 ? 0.66 : 0.86)
function boa(): Kind {
  const h = new Hide(),
    n = 24,
    u0 = 0.12,
    step = (BOA_LEN - u0) / (n - 1),
    spine = Array.from({ length: n }, (_, i) => {
      const u = u0 + i * step,
        y = boaHigh(u)
      return { bone: h.joint([0, y, BOA_FRONT + u]), u, y }
    })
  const hide = tones(0x8a7444, 0xa89058, 0xeadfb4),
    saddle = new T.Color(0x4a2c1a),
    rim = new T.Color(0xd8c488)
  const paint: Paint = (sin, p, i) => {
    const u = p[2] - BOA_FRONT,
      c = hide(sin, p, i),
      // saddle blotches down the back, pale-rimmed; a dark stripe through the head
      wave = Math.cos((u * Math.PI * 2) / 0.36)
    if (u > 0.3 && sin > -0.25) {
      if (wave > 0.35) c.lerp(saddle, 0.92)
      else if (wave > 0.05) c.lerp(rim, 0.55)
    } else if (u > 0.05 && u <= 0.3 && sin > 0.85) c.lerp(saddle, 0.8)
    return c
  }
  const us: number[] = []
  for (let u = 0; u < 0.3; u += 0.035) us.push(u)
  for (let u = 0.3; u < BOA_LEN; u += 0.062) us.push(u)
  us.push(BOA_LEN)
  h.loft(
    us.map((u): V => [0, boaHigh(u), BOA_FRONT + u]),
    us.map((u): [number, number] => [boaRadius(u), boaHigh(u)]),
    12, paint,
    (i) => {
      const f = Math.min(n - 1, Math.max(0, (us[i] - u0) / step)),
        a = Math.min(n - 2, Math.floor(f))
      return [spine[a].bone, spine[a + 1].bone, f - a]
    },
  )
  const head = spine[0].bone,
    y = boaHigh(u0),
    jaw = h.joint([0, y * 0.55, BOA_FRONT + 0.19], head),
    tongue = h.joint([0, y * 0.6, BOA_FRONT + 0.05], head)
  h.loft(
    [[0, y * 0.5, BOA_FRONT + 0.2], [0, y * 0.32, BOA_FRONT + 0.12], [0, y * 0.38, BOA_FRONT + 0.015]],
    [[0.068, 0.03], [0.078, 0.022], [0.01, 0.006]],
    10, (sin) => paintColor.setHex(sin > 0.3 ? 0xa0303a : 0xeadfb4), jaw,
  )
  for (const s of [-1, 1]) {
    h.ball([s * 0.078, y * 1.55, BOA_FRONT + 0.085], 0.022, 0.022, 0.024, flat(0xf0b428), head, 5, 7)
    h.ball([s * 0.091, y * 1.57, BOA_FRONT + 0.08], 0.007, 0.017, 0.01, flat(0x0a0806), head, 4, 5)
    h.limb([[s * 0.035, y * 0.85, BOA_FRONT + 0.04], [s * 0.035, y * 0.3, BOA_FRONT + 0.045]], [0.007, 0.001], flat(0xf6efdc), head, 4)
    h.limb([[0, y * 0.6, BOA_FRONT - 0.06], [s * 0.035, y * 0.6, BOA_FRONT - 0.12]], [0.006, 0.001], flat(0x7a1830), tongue, 4)
  }
  h.limb([[0, y * 0.6, BOA_FRONT + 0.05], [0, y * 0.6, BOA_FRONT - 0.062]], [0.008, 0.007], flat(0x7a1830), tongue, 4)
  return { ...none, geo: h.geometry(), joints: h.joints, size: 1, shadow: true, reach: [0.3, 0.9, 2.6], spine, jaw, tongue }
}

// The height a blow moves each by (m)
const TALL: Record<Critter, number> = { 'Land crab': 0.22, 'Cave bat': 0.35, Boa: 0.4, 'Giant crab': 0.8 }
const BUILD: Record<Critter, () => Kind> = { 'Land crab': () => crab(false), 'Cave bat': bat, Boa: boa, 'Giant crab': () => crab(true) }
const kinds = new Map<Critter, Kind>()
const Z = new T.Vector3(0, 0, 1),
  A = new T.Vector3(),
  B = new T.Vector3(),
  C = new T.Vector3(),
  Q = new T.Quaternion()
let born = 0

export class CritterActor {
  readonly root = new T.Group()
  readonly meta: { file: Critter }
  private tilt = new T.Group()
  private flex = new T.Group() // the bat's knocks; a crab takes them in its shell, over planted feet
  private body = new T.Group()
  private motion!: Motion
  private input = {} as CreaturePose & MotionIn
  private mesh: T.SkinnedMesh
  private material: T.MeshStandardMaterial
  private bones: T.Bone[]
  private kind: Kind
  private seen = true
  private fresh = true
  private frozen = false
  private tick = 0
  private acc = 0
  private time: number
  private readonly seed: number
  private lastX = 0
  private lastZ = 0
  private dirX = 0
  private dirZ = -1
  private go = 0
  private cycle = 0
  private travel = 0
  private told = 0 // the last wind-up seen, and the time left in a slam it ended with
  private slam = 0
  private flap = 0
  private eased: Record<string, number> = {}
  private readonly hue = new T.Color()

  constructor(name: Critter) {
    let kind = kinds.get(name)
    if (!kind) kinds.set(name, (kind = BUILD[name]()))
    this.kind = kind
    this.meta = { file: name }
    this.time = this.seed = (born++ * 1.618) % 7
    this.bones = kind.joints.map((j) => {
      const bone = new T.Bone(),
        p = kind.joints[j.parent]?.at ?? [0, 0, 0]
      bone.position.set(j.at[0] - p[0], j.at[1] - p[1], j.at[2] - p[2])
      return bone
    })
    kind.joints.forEach((j, i) => j.parent >= 0 && this.bones[j.parent].add(this.bones[i]))
    // DoubleSide for the bat's wing sheet, and one shader program for all four
    this.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.08, side: T.DoubleSide })
    this.mesh = new T.SkinnedMesh(kind.geo, this.material)
    this.mesh.add(this.bones[0])
    this.mesh.updateMatrixWorld(true)
    this.mesh.bind(new T.Skeleton(this.bones))
    this.mesh.boundingSphere = new T.Sphere(new T.Vector3(0, kind.reach[0], kind.reach[1]), kind.reach[2])
    this.mesh.receiveShadow = true
    this.mesh.onBeforeRender = () => {
      this.seen = true
    }
    this.body.scale.setScalar(kind.size)
    this.body.add(this.mesh)
    this.flex.add(this.body)
    this.tilt.add(this.flex)
    this.root.add(this.tilt)
    this.reset()
  }

  look(scale: number, tint: number, hue?: number, lift = 1) {
    this.root.scale.setScalar(scale)
    this.material.color.setScalar(hue === undefined ? tint : lift)
    if (hue !== undefined) this.material.color.multiply(this.hue.setHex(hue))
  }

  reset() {
    this.fresh = true
    this.frozen = false
    this.go = this.cycle = this.travel = this.acc = this.told = this.slam = 0
    this.eased = {}
    this.motion = new Motion({ height: TALL[this.meta.file], swim: false, knockable: true, seed: this.seed, crouch: 0 })
    this.tilt.rotation.set(0, 0, 0)
    this.flex.position.set(0, 0, 0)
    this.flex.rotation.set(0, 0, 0)
    this.body.rotation.set(0, 0, 0)
  }

  // Toward a target, so a pose never snaps when a timer field drops back to -1
  private ease(key: string, to: number, dt: number, rate = 12) {
    return (this.eased[key] = mix(this.eased[key] ?? to, to, this.fresh ? 1 : Math.min(1, dt * rate)))
  }

  pose(dt: number, p: CreaturePose, castShadow: boolean) {
    const k = this.kind,
      dead = p.dead01 >= 0
    this.mesh.castShadow = castShadow && k.shadow
    this.material.emissive.setRGB(...flash(p.hurt, p.wind01, p.heavy, dead))
    this.root.position.y += leapLift(p.dash01, p.leap, 0)
    if (this.frozen) return
    const rate = animRate(p.dist, this.seen)
    this.seen = false
    this.acc += dt
    this.tick++
    if (!this.fresh && !dead && (rate === 0 || (rate < 1 && this.tick % 2))) return
    const step = Math.min(this.acc, 0.1)
    this.acc = 0
    this.time += step
    // The ground covered since the last posed frame, in the root's frame: what the feet and the coils are planted against
    const { x, z } = this.root.position,
      a = -this.root.rotation.y,
      dx = x - this.lastX,
      dz = z - this.lastZ
    let moved = this.fresh ? 0 : Math.hypot(dx, dz)
    this.lastX = x
    this.lastZ = z
    if (moved > 2.5 || moved < 1e-4) moved = 0
    if (moved) {
      this.dirX = (dx * Math.cos(a) + dz * Math.sin(a)) / moved
      this.dirZ = (dz * Math.cos(a) - dx * Math.sin(a)) / moved
    }
    const dist = moved / (k.size * this.root.scale.x)
    this.go = moved ? Math.min(1, this.go + step * 10) : Math.max(0, this.go - step * 6)
    // Where the blow came from, in the root's frame
    const hurt = dead ? 0 : clamp01(p.hurt),
      hx = Math.sin(p.hitDir),
      hz = -Math.cos(p.hitDir)
    this.tilt.rotation.x = this.ease('pitch', k.wings.length ? 0 : p.pitch, step, 8)
    this.tilt.rotation.z = this.ease('roll', k.wings.length ? 0 : p.roll, step, 8)
    this.motion.step(Object.assign(this.input, p, { dt: step, x, y: this.root.position.y, z, yaw: -this.root.rotation.y }))
    if (k.legs.length) this.crabPose(step, p, dist, step ? dist / step : 0, hurt, hx, hz)
    else if (k.wings.length) this.batPose(step, p, hurt, hx, hz)
    else this.boaPose(step, p, dist, hurt, hx, hz)
    this.fresh = false
    if (dead && p.deadAge >= 0.8) this.frozen = true
  }

  private crabPose(dt: number, p: CreaturePose, dist: number, speed: number, hurt: number, hx: number, hz: number) {
    const k = this.kind,
      m = this.motion,
      dead = smooth(p.dead01),
      flip = dead || smooth(m.down / 0.85), // on its back: killed, or knocked over and kicking
      kick = dead ? 1 - dead : 1,
      unit = TALL[this.meta.file] / (k.size * this.root.scale.x),
      w = Math.max(0, p.wind01),
      d = p.dash01,
      striking = d >= 0 || p.wind01 >= 0,
      giant = k.size > 1
    // A slam has no lunge (the giant's): the wind-up simply ends, and that is the blow
    if (this.told > 0.8 && p.wind01 < 0 && d < 0 && p.stun <= 0 && p.dead01 < 0) this.slam = 0.35
    this.told = p.wind01
    this.slam = Math.max(0, this.slam - dt)
    // Flank first on the move, face-on to fight; each keeps to one flank, so a weaving crab does not spin about
    const turn = !striking && !this.slam && p.dead01 < 0 && this.go > 0.3 ? (this.seed > 3.5 ? 1 : -1) * k.side : 0
    const side = (this.body.rotation.y = this.ease('side', turn, dt, 9))
    const mx = this.dirX * Math.cos(side) - this.dirZ * Math.sin(side),
      mz = this.dirX * Math.sin(side) + this.dirZ * Math.cos(side),
      rx = hx * Math.cos(side) - hz * Math.sin(side),
      rz = hx * Math.sin(side) + hz * Math.cos(side)
    // Tetrapod gait: a planted foot runs back exactly as far as the body went
    const amp = Math.min(0.12, 0.045 + speed * 0.018),
      duty = 0.5
    this.cycle = (this.cycle + (dist * duty) / (2 * amp)) % 1
    const shell = this.bones[k.shell]
    // The slam: up through the wind-up, down hard so it lands as the dash ends
    const up = d >= 0 ? mix(1, -0.3, d * d * d) : this.slam ? -0.35 : smooth(w * 1.25),
      raise = d >= 0 ? (this.eased.raise = up) : this.ease('raise', up, dt, this.slam ? 28 : 10),
      rear = raise * (giant ? 0.3 : 0.16)
    const cs = Math.cos(side),
      sn = Math.sin(side),
      ox = m.x * unit,
      oz = m.z * unit
    shell.position.set(
      -rx * 0.055 * hurt + ox * cs - oz * sn,
      SHELL_Y * (1 - 0.14 * hurt) + m.y * unit + Math.sin(this.cycle * Math.PI * 4) * 0.008 * this.go + Math.sin(this.time * 2.2) * 0.005 + (p.wind01 >= 0 ? 0.02 * w : 0),
      -rz * 0.055 * hurt + ox * sn + oz * cs,
    )
    const reel = p.stun > 0 ? Math.sin(this.time * 9) * 0.12 : 0
    shell.rotation.set(Math.max(-0.12, rear) + m.pitch, -m.yaw, reel - m.roll)
    if (flip) {
      // Flipped onto its back with a hop, rocking while it tries to right itself
      shell.rotation.set(0, -m.yaw, -m.side * Math.PI * flip + (dead ? 0 : Math.sin(this.time * 12) * 0.3 * flip))
      shell.position.y = mix(SHELL_Y, 0.11, flip) + Math.sin(Math.PI * flip) * 0.3
    }
    Q.copy(shell.quaternion).invert()
    k.legs.forEach((leg) => {
      const ph = (this.cycle + leg.off) % 1,
        stance = ph < duty,
        u = stance ? ph / duty : (ph - duty) / (1 - duty),
        along = (stance ? 1 - 2 * u : 2 * smooth(u) - 1) * amp * this.go
      A.set(leg.f[0] + mx * along, stance ? 0 : Math.sin(Math.PI * u) * 0.075 * this.go, leg.f[2] + mz * along)
      A.sub(shell.position).applyQuaternion(Q)
      B.set(leg.h[0], leg.h[1] - SHELL_Y, leg.h[2])
      if (flip) {
        // legs fold in over the belly, knees out, twitching as they settle (kicking, while it lives)
        const kicking = Math.sin(this.time * 20 + leg.off * 9 + leg.f[2] * 30) * kick
        C.set(leg.h[0] * (0.7 + (dead ? 0 : 0.35 * kicking)), -0.17 - 0.05 * kicking, leg.f[2] * 0.6)
        A.lerp(C, flip)
      }
      // Two-bone reach with the knee up (out, once on its back)
      A.sub(B)
      const far = Math.min(leg.l1 + leg.l2 - 0.002, Math.max(Math.abs(leg.l1 - leg.l2) + 0.002, A.length()))
      A.normalize()
      C.set(Math.sign(leg.h[0]) * flip, 1 - flip, 0)
      C.addScaledVector(A, -C.dot(A)).normalize()
      const cos = clamp01((leg.l1 * leg.l1 + far * far - leg.l2 * leg.l2) / (2 * leg.l1 * far)),
        hip = this.bones[leg.hip],
        knee = this.bones[leg.knee]
      C.multiplyScalar(leg.l1 * Math.sqrt(1 - cos * cos)).addScaledVector(A, leg.l1 * cos)
      A.multiplyScalar(far).sub(C).normalize()
      hip.quaternion.setFromUnitVectors(leg.upper, C.normalize())
      A.applyQuaternion(knee.quaternion.copy(hip.quaternion).invert())
      knee.quaternion.setFromUnitVectors(leg.lower, A)
    })
    for (const c of k.claws) {
      const arm = this.bones[c.arm],
        idle = Math.sin(this.time * 2.6 + c.side * 1.9) * 0.08,
        // the giant lifts its great claw overhead and only braces with the other
        lift = giant && !c.big ? raise * 0.35 : raise * (giant ? 1.45 : 1.15),
        open = d >= 0 ? 0.75 * (1 - clamp01((d - 0.75) / 0.2)) : p.wind01 >= 0 ? 0.75 * w : Math.max(0, Math.sin(this.time * 3.3 + c.side)) * 0.25
      arm.rotation.set(mix(lift + idle * 0.5, -0.5 + (dead ? 0 : Math.sin(this.time * 13 + c.side) * 0.5), flip), c.side * (raise * 0.3 - idle * 0.4), 0)
      this.bones[c.finger].rotation.x = mix(open, 0.5, flip)
    }
  }

  private batPose(dt: number, p: CreaturePose, hurt: number, hx: number, hz: number) {
    const k = this.kind,
      m = this.motion,
      dead = smooth(p.dead01),
      floored = dead ? 0 : smooth(m.down / 0.85),
      h = TALL[this.meta.file] / this.root.scale.x,
      w = Math.max(0, p.wind01),
      d = p.dash01
    this.flap += dt * (floored ? 11 : p.stun > 0 ? 3 : 7.5 + Math.min(3, p.speed * 0.6)) * Math.PI * 2 * (1 - dead)
    // Climbs and hangs in the tell, then stoops to bite
    const high = d >= 0 ? mix(1.75, 0.95, d * d) : p.wind01 >= 0 ? mix(1.4, 1.75, smooth(w)) : p.stun > 0 ? 0.7 : 1.4 + Math.sin(this.time * 2.7) * 0.11,
      alt = d >= 0 ? (this.eased.alt = high) : this.ease('alt', high, dt, 7),
      nose = d >= 0 ? mix(0.5, -0.75, smooth(d * 2)) : this.ease('nose', p.wind01 >= 0 ? 0.6 * w : -0.12 * this.go, dt, 10)
    this.flex.position.set(m.x * h, m.y * h * (1 - dead), m.z * h)
    this.body.position.set(-hx * 0.2 * hurt, mix(mix(alt - Math.sin(this.flap) * 0.035, 0.07, dead * dead), 0.09, floored), -hz * 0.2 * hurt)
    this.body.rotation.set(nose * (1 - dead) + m.pitch * (1 - dead), -m.yaw, hurt * 0.5 * Math.sign(hx || 1) - m.roll * (1 - dead) - m.side * Math.PI * (0.92 * dead + 0.35 * floored))
    const beat = Math.sin(this.flap),
      late = Math.sin(this.flap - 1),
      tell = p.wind01 >= 0 ? smooth(w * 1.6) : 0,
      dive = d >= 0 ? smooth(d * 2.5) : 0
    for (const wing of k.wings) {
      const s = wing.side,
        inner = mix(mix(beat * 0.8 + 0.08, 0.95 + beat * 0.12, tell), 0.55, dive),
        outer = mix(mix(late * 0.65, 0.35, tell), -0.2, dive)
      this.bones[wing.shoulder].rotation.set(0, -s * (0.65 * dive + 0.9 * dead), s * mix(inner, -0.35, dead))
      this.bones[wing.wrist].rotation.set(0, -s * (0.5 * dive + 1.3 * dead), s * mix(outer, -0.9, dead))
    }
    this.bones[k.jaw].rotation.x = -(d >= 0 ? 0.8 * (1 - clamp01((d - 0.8) / 0.15)) : 0.65 * w + 0.3 * dead)
  }

  private boaPose(dt: number, p: CreaturePose, dist: number, hurt: number, hx: number, hz: number) {
    const k = this.kind,
      m = this.motion,
      dead = smooth(p.dead01),
      writhe = dead ? 0 : smooth(m.down / 0.85),
      h = TALL[this.meta.file] / (k.size * this.root.scale.x),
      wave = Math.PI * 2 / 1.25,
      w = Math.max(0, p.wind01),
      d = p.dash01
    // The wave stands still on the ground and the body pours through it
    this.travel = (this.travel + dist) % 1.25
    const headUp = d >= 0 ? mix(1, 0.32, d * d) : p.wind01 >= 0 ? mix(0.2, 1, smooth(w * 1.3)) : p.stun > 0 ? 0.06 : 0.2 + Math.sin(this.time * 1.7) * 0.035,
      lift = d >= 0 ? (this.eased.lift = headUp) : this.ease('lift', headUp, dt, 8),
      strike = d >= 0 ? mix(-0.22, 0.75, d * d) : -0.22 * smooth(w),
      lunge = d >= 0 ? (this.eased.lunge = strike) : this.ease('lunge', strike, dt, 6),
      coil = this.ease('coil', d >= 0 ? 1 - d : w, dt, 9)
    const at = (u: number, y: number, out: T.Vector3) => {
      const front = smooth(1 - u / 1.1),
        hit = smooth(1 - u / 1.8) * hurt
      out.set(
        Math.sin(wave * (u - this.travel)) * 0.17 * smooth(u / 0.7) * (1 - u / 6) + coil * 0.3 * Math.sin((u * Math.PI * 2) / 0.8) * clamp01((1.4 - u) / 0.6) - hx * 0.16 * hit,
        // struck, the front jerks up; knocked over, humps run down the body as it thrashes
        y + lift * smooth(1 - u / 1.15) + hit * 0.14 + writhe * Math.max(0, Math.sin(this.time * 9 - u * 3)) * 0.24,
        BOA_FRONT + u - lunge * front - hz * 0.16 * hit,
      )
      const head = smooth(1 - u / 0.9)
      out.x += m.x * h * smooth(1 - u / 2) + Math.sin(m.head) * 0.22 * head + m.bend * 0.45 * smooth(1 - u / 1.4) - m.tail * 0.28 * smooth((u - 1.4) / 1.6) + writhe * Math.sin(this.time * 11 - u * 4) * 0.22
      out.z += m.z * h * smooth(1 - u / 2)
      if (dead) {
        // Curls into a loose spiral as it dies, to the side it was thrown
        const turn = u * 3.4,
          r = 0.62 - u * 0.12
        out.x = mix(out.x, Math.sin(turn) * r * m.side, dead)
        out.y = mix(out.y, y, dead)
        out.z = mix(out.z, 0.35 - Math.cos(turn) * r, dead)
      }
      return out
    }
    const seg = k.spine[1].u - k.spine[0].u
    for (const s of k.spine) {
      const bone = this.bones[s.bone]
      at(s.u - seg / 2, s.y, A)
      at(s.u + seg / 2, s.y, B).sub(A).normalize()
      bone.quaternion.setFromUnitVectors(Z, B)
      // belly up from the head back
      if (dead || writhe) bone.quaternion.multiply(Q.setFromAxisAngle(Z, -m.side * Math.PI * 0.85 * (dead || writhe * (0.8 + 0.2 * Math.sin(this.time * 9 - s.u * 3))) * smooth(1 - s.u / 2.4)))
      at(s.u, s.y, bone.position)
    }
    this.bones[k.jaw].rotation.x = -(d >= 0 ? 0.85 * (1 - clamp01((d - 0.85) / 0.15)) : 0.5 * w + 0.35 * dead)
    const flick = (this.time + this.seed) % 2.3
    this.bones[k.tongue].scale.setScalar(p.dead01 >= 0 ? 0.8 : d >= 0 || flick > 0.35 ? 0.05 : 0.3 + 0.7 * Math.abs(Math.sin((flick * Math.PI * 2) / 0.175)))
  }

  dispose() {
    this.material.dispose()
    this.mesh.skeleton.dispose()
    this.root.removeFromParent()
  }
}
