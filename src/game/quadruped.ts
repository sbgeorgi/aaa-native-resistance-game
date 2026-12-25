import * as T from 'three'
import { Spring, Strand, clamp, ease, mix, reach } from './physics'

// Coati, tapir and iguana on one rig. Feet are planted in the world and reached by IK, so they cannot skate; torso, head, ears and
// tail are posed in the model's own frame (forward -Z), whatever axes the bones were built with. The caller moves root x/z and yaw.
export type Species = 'coati' | 'tapir' | 'iguana'
export type Act = '' | 'look' | 'sniff' | 'shake' | 'scratch' | 'rear' | 'bob'
export type Gesture = {
  speed: number // m/s along the way it faces
  turn: number // yaw rate, rad/s, + to the right
  graze?: boolean
  alert?: boolean
  lie?: boolean // rest, or an iguana basking
  flee?: boolean
  skid?: boolean // sliding stop before turning back
  act?: Act
  k?: number // progress of the act, 0..1
  look?: number // head yaw to what it watches, + to the right
  hop?: number // progress of a startled hop, -1 none
}

// foot phase offsets [front left, front right, hind left, hind right] and duty factor
const GAITS = [{ o: [0.25, 0.75, 0, 0.5], duty: 0.66 }, { o: [0.5, 0, 0, 0.5], duty: 0.5 }, { o: [0.55, 0.68, 0, 0.12], duty: 0.36 }]
const PACE: Record<Species, [number, number]> = { coati: [1.3, 3.1], tapir: [1.4, 3], iguana: [0, 9] }

type Bone = { o: T.Object3D; local: T.Quaternion; pos: T.Vector3; at: T.Vector3; q: T.Quaternion; pw: T.Quaternion; ps: number }
type Leg = {
  bone: [Bone, Bone, Bone]; axis: T.Vector3[]; l1: number; l2: number; l3: number; top: number; off: number
  toe: T.Vector3; front: boolean; side: number
  plant: T.Vector3; from: T.Vector3; to: T.Vector3; at: T.Vector3; swing: boolean; u0: number; k: number
}

const X = new T.Vector3(1, 0, 0), UP = new T.Vector3(0, 1, 0)
const V = new T.Vector3(), W = new T.Vector3(), U = new T.Vector3(), H = new T.Vector3(), MID = new T.Vector3(), END = new T.Vector3(), ANKLE = new T.Vector3(), POLE = new T.Vector3()
const H2 = new T.Vector3()
const Q = new T.Quaternion(), D = new T.Quaternion(), PQ = new T.Quaternion(), WQ = new T.Quaternion(), E = new T.Euler(), M = new T.Matrix4(), INV = new T.Matrix4(), ONE = new T.Vector3()
const NOWIND = new T.Vector3(), NONE: { c: T.Vector3; r: number }[] = []

function take(root: T.Object3D, o: T.Object3D): Bone {
  const at = new T.Vector3(), q = new T.Quaternion(), pw = new T.Quaternion()
  M.copy(INV).multiply(o.parent!.matrixWorld).decompose(W, pw, ONE)
  const ps = ONE.x
  M.copy(INV).multiply(o.matrixWorld).decompose(at, q, ONE)
  return { o, local: o.quaternion.clone(), pos: o.position.clone(), at, q, pw, ps }
}
// Turns a bone by a rotation given in the model's frame, on top of its bind pose
function turn(b: Bone | undefined, x: number, y: number, z: number) {
  if (!b) return
  D.setFromEuler(E.set(x, y, z, 'YXZ'))
  b.o.quaternion.copy(b.pw).invert().multiply(D).multiply(b.pw).multiply(b.local)
}
// Points a bone's own axis along a world direction with the least twist from where its parent carries it; leaves its world turn in WQ
function aim(b: Bone, axis: T.Vector3, parent: T.Quaternion, dir: T.Vector3) {
  WQ.copy(parent).multiply(b.o.quaternion)
  V.copy(axis).applyQuaternion(WQ).normalize()
  Q.setFromUnitVectors(V, W.copy(dir).normalize())
  WQ.premultiply(Q)
  b.o.quaternion.copy(parent).invert().multiply(WQ)
}

export type Quad = ReturnType<typeof bindQuadruped>

export function bindQuadruped(root: T.Object3D, species: Species, floor?: (x: number, z: number) => number, seed = 1) {
  const sprawl = species === 'iguana'
  const need = (n: string) => { const o = root.getObjectByName(n); if (!o) throw new Error(`${species}: bone ${n} missing`); return o }
  const bind = () => { root.updateMatrixWorld(true); INV.copy(root.matrixWorld).invert() }
  bind()
  // built facing +Z: turn it round inside the root
  if (take(root, need('head')).at.z > take(root, need('hips')).at.z) {
    for (const c of root.children) { c.position.applyAxisAngle(UP, Math.PI); c.quaternion.premultiply(Q.setFromAxisAngle(UP, Math.PI)) }
    bind()
  }
  const bone = (n: string) => take(root, need(n)), maybe = (n: string) => (root.getObjectByName(n) ? bone(n) : undefined)
  const hips = bone('hips'), spine = bone('spine'), chest = bone('chest'), neck = bone('neck'), head = bone('head')
  const ears = [maybe('earL'), maybe('earR')], dewlap = maybe('dewlap'), jaw = maybe('jaw')
  const tail: Bone[] = []
  for (let i = 0; root.getObjectByName('tail' + i); i++) tail.push(bone('tail' + i))
  const legs: Leg[] = ['FL', 'FR', 'HL', 'HR'].map((id, i) => {
    const u = bone(id + 'u'), l = bone(id + 'l'), f = bone(id + 'f')
    // legs stand upright in the bind pose: the sole is under the last joint
    const toe = new T.Vector3(f.at.x, 0, f.at.z)
    const axisTo = (b: Bone, to: T.Vector3) => to.clone().sub(b.at).applyQuaternion(Q.copy(b.q).invert()).normalize()
    return {
      bone: [u, l, f], axis: [axisTo(u, l.at), axisTo(l, f.at), axisTo(f, toe)], l1: u.at.distanceTo(l.at), l2: l.at.distanceTo(f.at), l3: f.at.distanceTo(toe), top: u.at.y, off: i,
      toe, front: i < 2, side: i % 2 ? 1 : -1, plant: new T.Vector3(), from: new T.Vector3(), to: new T.Vector3(), at: new T.Vector3(), swing: false, u0: 0, k: 0,
    }
  })
  // tail tip: one more segment in line with the last
  const rest: number[] = [], guide: T.Vector3[] = [], tailAxis: T.Vector3[] = []
  for (let i = 0; i < tail.length; i++) {
    const tip = i + 1 < tail.length ? tail[i + 1].at : tail[i].at.clone().multiplyScalar(2).sub(i ? tail[i - 1].at : hips.at)
    rest.push(Math.max(0.01, tail[i].at.distanceTo(tip)))
    tailAxis.push(tip.clone().sub(tail[i].at).applyQuaternion(Q.copy(tail[i].q).invert()).normalize())
    guide.push(new T.Vector3())
  }
  if (tail.length) guide.push(new T.Vector3())
  let s = seed * 2654435761 >>> 0 || 1
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
  return {
    root, species, sprawl, floor: floor ?? (() => root.position.y), hips, spine, chest, neck, head, ears, dewlap, jaw, tail, legs, rest, guide, tailAxis,
    strand: tail.length ? new Strand(rest.slice(), { stiff: 0.16, drag: 5, weight: 0.25 }) : null, // a copy: its lengths are rescaled each frame
    fz: (legs[0].bone[0].at.z + legs[1].bone[0].at.z) / 2, hz: (legs[2].bone[0].at.z + legs[3].bone[0].at.z) / 2, width: Math.max(0.05, Math.abs(legs[1].toe.x)),
    phase: rnd(), seed: rnd() * 100, drop: 0, rnd, last: new T.Vector3(1e9, 0, 0), vel: new T.Vector3(),
    weight: new Spring(), lean: new Spring(), ear: [new Spring(), new Spring()], flick: [rnd() * 3, rnd() * 3], lastSpeed: 0,
    b: { gait: 0, graze: 0, alert: 0, lie: 0, rear: 0, scratch: 0, skid: 0, look: 0, flee: 0, sniff: 0, hop: 0 },
  }
}

const near = (a: number, b: number, rate: number, h: number) => a + (b - a) * (1 - Math.exp(-rate * h))

export function animateQuadruped(q: Quad, dt: number, t: number, g: Gesture) {
  const h = Math.min(0.05, dt)
  if (h <= 0) return
  const { root, b, sprawl, legs } = q, S = root.scale.x || 1, ry = root.rotation.y, cy = Math.cos(ry), sy = Math.sin(ry), pos = root.position
  const fresh = q.last.distanceToSquared(pos) > 4
  if (fresh) { q.vel.set(0, 0, 0); q.last.copy(pos) }
  V.copy(pos).sub(q.last).divideScalar(h); V.y = 0
  q.vel.lerp(V, 1 - Math.exp(-25 * h)); q.last.copy(pos)
  const v = Math.max(0, g.speed), moving = Math.min(1, v / 0.35), act = g.act ?? ''
  const k = clamp(g.k ?? 0), env = Math.min(1, Math.sin(Math.PI * k) * 2.5) // acts ease in and out
  const [trotAt, gallopAt] = PACE[q.species]
  b.gait = near(b.gait, v < trotAt ? 0 : v < gallopAt ? 1 : 2, 6, h)
  b.graze = near(b.graze, g.graze && v < 0.5 ? 1 : 0, 3, h)
  b.alert = near(b.alert, g.alert ? 1 : 0, g.alert ? 18 : 7, h) // the head snaps up, and settles slowly
  b.lie = near(b.lie, g.lie && v < 0.1 ? 1 : 0, 2.5, h)
  b.rear = near(b.rear, act === 'rear' && v < 0.1 ? env : 0, 5, h)
  b.scratch = near(b.scratch, act === 'scratch' && v < 0.1 ? env : 0, 8, h)
  b.sniff = near(b.sniff, act === 'sniff' ? env : 0, 5, h)
  b.skid = near(b.skid, g.skid ? 1 : 0, 12, h)
  b.flee = near(b.flee, g.flee ? 1 : 0, 6, h)
  b.look = near(b.look, clamp(g.look ?? 0, -1.3, 1.3), g.alert ? 14 : 6, h)
  const hop = g.hop !== undefined && g.hop >= 0 ? Math.sin(Math.PI * clamp(g.hop)) : 0

  // ---- cadence: stride grows with speed, and the step follows it so a stance foot travels exactly as fast as the ground
  const gi = b.gait < 1 ? 0 : 1, gk = clamp(b.gait - gi), lo = GAITS[sprawl ? 1 : gi], hi = GAITS[sprawl ? 1 : gi + 1]
  const duty = sprawl ? mix(0.62, 0.45, clamp(v / 2)) : mix(lo.duty, hi.duty, gk), gal = sprawl ? 0 : Math.max(0, b.gait - 1)
  const front = legs[0], L = front.l1 + front.l2 + front.l3, legLen = L * S
  // a tapir is a heavy barrel: it gallops with a short reach, a stiff back and a clear rise, or its belly drags
  const heavy = q.species === 'tapir'
  const stride = sprawl ? Math.min(legLen * 1.1, 0.25 * legLen + v * 0.35 * Math.sqrt(legLen)) : Math.min(legLen * (b.gait > 1.5 ? (heavy ? 0.72 : 1.15) : 0.78), 0.12 * legLen + v * 0.3 * Math.sqrt(legLen))
  const freq = v > 0.04 ? Math.min(sprawl ? 9 : 5.5, (v * duty) / Math.max(0.02, stride)) : 0
  q.phase = (q.phase + freq * h) % 1
  const ph = q.phase * Math.PI * 2, travel = freq ? (v * duty) / freq : 0

  // ---- the ground under it
  const at = (x: number, z: number) => q.floor(pos.x + (x * cy + z * sy) * S, pos.z + (-x * sy + z * cy) * S)
  const hf = at(0, q.fz), hb = at(0, q.hz), span = Math.max(0.05, q.hz - q.fz)
  const slope = clamp(Math.atan2(hf - hb, span * S), -0.75, 0.75), roll = clamp(Math.atan2(at(q.width, 0) - at(-q.width, 0), 2 * q.width * S), -0.3, 0.3)

  // ---- torso. A long step drops the body until the legs can reach it
  let sinkF = 0, sinkH = 0
  for (const l of legs) {
    const reachable = (l.l1 + l.l2 + l.l3) * 0.97, out = Math.hypot(l.toe.x - l.bone[0].at.x, l.toe.z - l.bone[0].at.z), half = travel / S / 2
    const sink = clamp(l.top - Math.sqrt(Math.max(0, reachable * reachable - half * half - out * out)), 0, l.top * (heavy ? 0.34 - 0.2 * gal : 0.34))
    if (l.front) sinkF += sink / 2; else sinkH += sink / 2
  }
  const flex = gal * moving * (heavy ? 0.07 : 0.2) * Math.sin(ph + 0.6)
  // the tapir rises when all four are off the ground, half a stride round
  const bob = sprawl ? 0 : moving * L * (gal > 0.5 ? (heavy ? 0.06 * Math.max(-0.2, -Math.cos(ph)) : 0.075 * Math.sin(ph + 0.8)) : 0.022 * Math.sin(ph * 2))
  // weight: the body lags its own speed changes and the ground rising under it
  const acc = clamp((v - q.lastSpeed) / h, -12, 12); q.lastSpeed = v
  q.lean.step(-acc * 0.012, 3, 0.55, h)
  q.weight.step(0, 4, 0.4, h)
  if (hop > 0) b.hop = 1
  else if (b.hop > 0) { b.hop = 0; q.weight.kick(-L * 4) } // lands heavy
  const sit = Math.max(b.scratch, b.skid)
  const pitch = slope + gal * moving * (heavy ? 0.04 : 0.1) * Math.sin(ph + 2.2) + Math.atan2(sinkH - sinkF, span) + q.lean.x + (sprawl ? 0 : b.rear * 1.15 + sit * 0.2 - b.graze * 0.07)
  const shake = act === 'shake' ? env * 1.5 * Math.sin(t * 31) : 0 // about 5 a second: faster blurs into nothing
  const lieDrop = b.lie * q.hips.at.y * (sprawl ? 0.43 : 0.52) // the lizard's belly just meets the ground
  const y = ((hf + hb) / 2 - pos.y) / S + bob - (sinkF + sinkH) / 2 - (sprawl ? 0 : L * 0.04) - lieDrop - b.scratch * L * 0.22 - b.skid * L * 0.14 - b.graze * L * (sprawl ? 0 : 0.05) + hop * L * 0.55 + q.weight.x - q.drop / S
  const lean = clamp(g.turn * v * 0.025, -0.22, 0.22)
  const wave = sprawl ? Math.sin(ph) * moving * mix(0.2, 0.32, clamp(v / 2)) : 0
  const breathe = Math.sin(t * (2.2 + b.flee * 4) + q.seed) * (0.016 + b.lie * 0.024)
  turn(q.hips, pitch - flex * 0.6, g.turn * 0.04 - wave * 0.7, roll - lean * 0.5 + shake * 0.22 + (sprawl ? 0 : moving * (1 - gal) * 0.035 * Math.sin(ph)) + b.scratch * 0.14)
  // pitch about the middle of the body, or about the hips when it rears up
  const pz = mix((q.fz + q.hz) / 2, q.hz, b.rear)
  W.set(0, q.hips.at.y, pz)
  V.copy(q.hips.at).sub(W).applyAxisAngle(X, pitch).add(W).sub(q.hips.at)
  V.y += y
  if (b.rear > 0.01) V.y += b.rear * L * 0.06
  q.hips.o.position.copy(q.hips.pos).add(V.applyQuaternion(Q.copy(q.hips.pw).invert()).divideScalar(q.hips.ps))
  turn(q.spine, flex, -g.turn * 0.06 + wave - b.scratch * 0.22, shake * -0.14 + lean * -0.2) // it curls round to the paw
  turn(q.chest, -flex * 0.3 - b.rear * 0.1, -g.turn * 0.06 + wave * 0.5 - b.scratch * 0.22, shake * 0.2 - (sprawl ? 0 : moving * (1 - gal) * 0.03 * Math.sin(ph)))
  q.spine.o.scale.setScalar(1 + breathe); q.chest.o.scale.setScalar(1 / (1 + breathe))

  // ---- head: grazes and chews, sniffs, lifts when alert, watches what worries it, stays level over a pitching body
  const idle = (1 - moving) * (1 - b.graze) * (1 - b.alert) * (1 - b.sniff)
  // every few seconds a grazer lifts its head with its mouth full and looks about
  const peek = b.graze * ease(clamp(Math.sin(t * 1.15 + q.seed) * 3 - 1.7))
  const graze = b.graze - peek
  const chew = b.graze * Math.sin(t * 9.5 + q.seed) * 0.13 * (Math.sin(t * 0.9 + q.seed) > -0.4 ? 1 : 0)
  const nose = b.sniff * Math.sin(t * 13) * 0.05
  const up = act === 'look' ? env : 0
  const nod = moving * (1 - gal) * 0.06 * Math.sin(ph * 2) + gal * moving * 0.14 * Math.sin(ph + 3.4)
  const bobs = act === 'bob' ? env * Math.max(0, Math.sin(k * Math.PI * 10)) : 0 // the iguana's head bob
  // glances: it turns its head, holds, and turns elsewhere
  const wander = idle * (clamp(Math.sin(t * 0.8 + q.seed) * 2.2, -1, 1) * 0.5 + Math.sin(t * 0.43 + q.seed * 2) * 0.25)
  const crane = sprawl ? 0 : idle * clamp(Math.sin(t * 0.53 + q.seed * 3) * 2) * 0.16
  // tears off a mouthful: a sharp little lift that reads from across a clearing
  const bite = sprawl ? 0 : graze * Math.max(0, Math.sin(t * 2.3 + q.seed)) ** 4
  const rooting = b.graze * (Math.sin(t * 1.7 + q.seed) * 0.5 + peek * Math.sin(q.seed) * 1.4)
  // how far neck and head bend to put the nose on the ground just ahead of the forefeet; a tapir's snout already hangs
  const down = sprawl ? 0.35 : q.species === 'coati' ? 1 : 1.05, tip = sprawl ? -0.19 : q.species === 'coati' ? -0.35 : 0.45
  const probe = graze * Math.sin(t * 4.1 + q.seed) * (sprawl ? 0.03 : 0.11)
  turn(q.neck, -graze * down + bite * 0.24 + peek * 0.25 + b.alert * 0.28 + up * 0.35 + b.flee * 0.1 - b.sniff * down * 0.7 - pitch * 0.45 + nod + crane + breathe * b.lie * 2.5 + bobs * 0.35 + (sprawl ? b.lie * 0.25 : 0) - b.scratch * 0.4, -b.look * 0.45 - wander * 0.4 - rooting * 0.5 - wave * 0.4 - b.scratch * 0.5, shake * -0.25 - b.scratch * 0.45)
  turn(q.head, graze * tip + bite * 0.2 + probe + chew + nose - b.alert * 0.08 + up * 0.3 - b.rear * 0.75 - pitch * 0.25 - nod * 0.5 - crane * 0.4 + bobs * 0.2, -b.look * 0.55 - wander * 0.6 - rooting * 0.5 - b.scratch * 0.3, shake * 0.4 - b.scratch * 0.45)
  turn(q.jaw, -Math.max(0, chew) * 2, 0, 0)
  // ears flick on their own, prick up when alert, pin back when running
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, e = q.ear[i]
    if (t > q.flick[i]) { e.kick(9 + q.rnd() * 6); q.flick[i] = t + 0.7 + q.rnd() * (b.graze > 0.5 ? 2 : 5) }
    const a = e.step(b.flee * 1 - b.alert * 0.25 + b.lie * 0.35 + up * -0.2, 6, 0.3, h)
    turn(q.ears[i], a + shake * 0.5 * s, s * a * 0.4, s * a * 0.25 + shake * 0.7)
  }
  if (q.dewlap) { // flares forward
    const open = act === 'bob' ? env : b.alert * 0.7
    turn(q.dewlap, open * 0.75, 0, 0)
    q.dewlap.o.scale.setScalar(mix(0.8, 1.3, open))
  }
  // tail: the rigid pose first, then it swings as a chain. A coati carries it high when it trots
  const high = q.species === 'coati' ? Math.min(1, b.gait) * moving * 0.3 + b.alert * 0.2 : 0
  // no two tails of a troop hang alike: each lets its hook out by its own amount (never tighter than built, that knots it over the rump)
  const unhook = q.species === 'coati' ? 0.04 + q.seed * 0.0012 : 0, curl = q.species === 'coati' ? q.seed / 100 - 0.5 : 0
  for (let i = 0; i < q.tail.length; i++) {
    const sway = sprawl
      ? Math.sin(ph - i * 0.75) * moving * 0.3 + Math.sin(t * 0.7 - i * 0.6 + q.seed) * 0.03
      : Math.sin(t * 1.9 - i * 0.85 + q.seed) * (q.species === 'coati' ? 0.16 : 0.2) + Math.sin(ph - i) * moving * 0.06 + shake * 0.35 + curl * Math.sin(q.seed + i * 0.5) * 0.3
    turn(q.tail[i], (i === 0 ? -high * (1 - b.rear) + b.rear * 0.55 + b.lie * 0.5 : -high * 0.12 + b.rear * 0.08) + (sprawl ? 0 : Math.sin(ph * 2 - i) * moving * 0.05 + unhook), sway, 0)
  }
  for (const l of legs) for (const n of l.bone) n.o.quaternion.copy(n.local)
  root.updateMatrixWorld(true)

  if (q.strand) {
    const n = q.tail.length
    for (let i = 0; i < n; i++) q.guide[i].setFromMatrixPosition(q.tail[i].o.matrixWorld)
    q.tail[n - 1].o.matrixWorld.decompose(U, PQ, ONE)
    q.guide[n].copy(q.tailAxis[n - 1]).applyQuaternion(PQ).multiplyScalar(q.rest[n - 1] * S).add(q.guide[n - 1])
    for (let i = 0; i < n; i++) q.strand.rest[i] = q.rest[i] * S
    q.strand.step(h, q.guide, NOWIND, NONE, Math.min(hb, pos.y) + 0.01)
    q.tail[0].o.parent!.matrixWorld.decompose(U, PQ, ONE)
    for (let i = 0; i < n; i++) {
      H.copy(q.strand.p[i + 1]).sub(q.strand.p[i])
      aim(q.tail[i], q.tailAxis[i], PQ, H)
      PQ.copy(WQ)
    }
  }

  // ---- legs
  const still = freq === 0
  let lifted = 0
  for (const l of legs) if (l.swing) lifted++
  for (let i = 0; i < 4; i++) {
    const l = legs[i]
    const offs = sprawl ? GAITS[1].o[i] : lo.o[i] + (((hi.o[i] - lo.o[i] + 1.5) % 1) - 0.5) * gk
    const p = (q.phase + 1 - offs + 1) % 1, u = clamp((p - duty) / (1 - duty))
    const lift = l.top * S * (sprawl ? 0.5 : 0.12 + 0.07 * b.gait + b.flee * 0.05)
    // where this foot belongs under the body, now or `ahead` seconds from now
    const home = (out: T.Vector3, ahead: number) => {
      const a = ry - g.turn * ahead, c = Math.cos(a), s = Math.sin(a)
      // lying down, the forepaws stretch out ahead of the chest and the hind feet come forward beside the flanks
      const x = l.toe.x + l.side * b.lie * (sprawl ? 0 : l.front ? 0.2 : 0.34) * l.top
      const z = l.toe.z - (b.lie * (sprawl ? 0.25 : l.front ? 0.9 : 0.5) + b.skid * (l.front ? 0.2 : 0.12)) * l.top
      out.set(pos.x + q.vel.x * ahead + (x * c + z * s) * S, 0, pos.z + q.vel.z * ahead + (-x * s + z * c) * S)
      out.y = q.floor(out.x, out.z)
      return out
    }
    home(H, 0)
    if (fresh || hop > 0) { l.plant.copy(H); l.swing = false; l.at.copy(H); l.at.y += hop * L * S * (l.front ? 0.6 : 0.4) }
    else if (b.skid > 0.3) { // braced and sliding
      l.plant.lerp(H, 1 - Math.exp(-7 * h)); l.plant.y = q.floor(l.plant.x, l.plant.z); l.swing = false; l.at.copy(l.plant)
    } else {
      const lost = Math.hypot(l.plant.x - H.x, l.plant.z - H.z)
      if (!still) {
        if (p >= duty && (l.swing || u < 0.6)) {
          if (!l.swing) { l.swing = true; l.from.copy(l.plant); l.u0 = u }
          l.k = clamp((u - l.u0) / Math.max(0.05, 1 - l.u0))
          home(l.to, ((1 - u) * (1 - duty) + duty / 2) / freq)
        } else if (l.swing) { l.swing = false; l.plant.copy(l.to); l.plant.y = q.floor(l.to.x, l.to.z) }
        else if (lost > legLen * 0.95) { l.swing = true; l.from.copy(l.plant); l.u0 = u; l.k = 0; l.to.copy(H) }
      } else if (l.swing) {
        l.k += h / 0.18; l.to.copy(H)
        if (l.k >= 1) { l.swing = false; l.plant.copy(H) }
      } else if (lost > l.top * S * (b.lie > 0.05 ? 0.04 : 0.16) && lifted === 0) { l.swing = true; l.from.copy(l.plant); l.k = 0; l.to.copy(H); lifted++ }
      if (l.swing) { l.at.lerpVectors(l.from, l.to, ease(l.k)); l.at.y = mix(l.from.y, l.to.y, ease(l.k)) + Math.sin(Math.PI * l.k) * lift * (still ? 0.6 : 1) }
      else l.at.copy(l.plant)
      if (l.swing) l.at.y = Math.max(l.at.y, q.floor(l.at.x, l.at.z)) // over a step's edge, not through it
    }
  }
  let short = 0
  for (const l of legs) short = Math.max(short, solve(q, l, ry, cy, sy, S, l.swing ? Math.sin(Math.PI * l.k) : 0, hop, t))
  // a foot on the ground that the leg does not reach (downhill, a step down) takes the body down to it, and it comes up again slowly
  const extra = Math.min(short, legs[0].top * S * 0.45 - q.drop)
  if (extra > 0.01) {
    q.drop += extra
    q.hips.o.position.add(V.set(0, -extra, 0).applyQuaternion(Q.copy(q.hips.pw).invert()).divideScalar(q.hips.ps))
    root.updateMatrixWorld(true)
    for (const l of legs) solve(q, l, ry, cy, sy, S, l.swing ? Math.sin(Math.PI * l.k) : 0, hop, t)
  } else if (short <= 0) q.drop = near(q.drop, 0, 3, h)
}

// Reaches one leg to its foot; returns how many metres too high the hip is for a foot that stands
function solve(q: Quad, l: Leg, ry: number, cy: number, sy: number, S: number, fold: number, hop: number, t: number) {
  const { b, sprawl } = q, [u, n, f] = l.bone
  u.o.parent!.matrixWorld.decompose(V, PQ, ONE)
  U.setFromMatrixPosition(u.o.matrixWorld)
  const rear = l.front ? b.rear : 0, scratch = !l.front && l.side > 0 ? b.scratch : 0
  H.copy(l.at)
  if (rear > 0.01) { // paws hang in front of the raised chest
    V.set(U.x - sy * l.top * S * 0.3, U.y - l.top * S * 0.62, U.z - cy * l.top * S * 0.3)
    H.lerp(V, rear)
  }
  if (scratch > 0.01) { // a hind paw comes forward, outside the flank, and rakes behind the ear
    V.setFromMatrixPosition(q.head.o.matrixWorld)
    const r = Math.sin(t * 30) * l.top * S * 0.14, out = l.top * S * 0.55
    V.x += cy * out - sy * (r - out * 0.3); V.z += -sy * out - cy * (r - out * 0.3); V.y += r * 0.6 - l.top * S * 0.25
    H.lerp(V, scratch)
  }
  // the pastern leans with the line to the hip, so a long step still reaches
  const back = ((H.x - U.x) * sy + (H.z - U.z) * cy) / S
  if (sprawl) ANKLE.set(H.x, H.y + l.l3 * S, H.z)
  else {
    const stand = (l.front ? 0 : 0.34) - clamp(Math.atan2(back, l.top), -0.9, 0.9) * 0.75 - fold * (l.front ? (q.species === 'tapir' ? 0.8 : 1.25) : 0.9) - rear * 0.7 - hop * (l.front ? 1 : 0.5) - scratch * 0.9
    const c = mix(stand, 1.35, b.lie) // lying, the pastern rests flat on the ground
    const s = Math.sin(c) * l.l3 * S
    ANKLE.set(H.x + sy * s, H.y + Math.cos(c) * l.l3 * S, H.z + cy * s)
  }
  if (sprawl) POLE.set(cy * l.side, 1.1, -sy * l.side).addScaledVector(V.set(sy, 0, cy), l.front ? 0.5 : -0.5)
  else POLE.set(sy, 0, cy).multiplyScalar(l.front ? 1 : -1).addScaledVector(V.set(cy, 0, -sy), l.side * (b.lie * (l.front ? 0.5 : 1.3) + scratch * 3))
  let short = 0
  if (!l.swing && rear < 0.01 && scratch < 0.01 && hop === 0) {
    const far = (l.l1 + l.l2) * S * 0.998, flat = Math.hypot(U.x - ANKLE.x, U.z - ANKLE.z), up = U.y - ANKLE.y
    short = Math.max(0, up - Math.sqrt(Math.max(0, far * far - flat * flat)))
  }
  reach(U, ANKLE, POLE, l.l1 * S, l.l2 * S, MID, END)
  aim(u, l.axis[0], PQ, H2.copy(MID).sub(U))
  PQ.copy(WQ)
  aim(n, l.axis[1], PQ, H2.copy(END).sub(MID))
  PQ.copy(WQ)
  // a lizard's long toes lie flat as they were built; a paw or hoof continues the line of the pastern
  if (sprawl) f.o.quaternion.copy(PQ).invert().multiply(WQ.setFromAxisAngle(UP, ry).multiply(f.q))
  else aim(f, l.axis[2], PQ, H2.copy(H).sub(END))
  return short
}

// World position of a paw's sole, from the posed bones (after updateMatrixWorld)
export function sole(q: Quad, i: number, out: T.Vector3) {
  const l = q.legs[i], f = l.bone[2]
  f.o.matrixWorld.decompose(V, WQ, ONE)
  return out.copy(l.axis[2]).applyQuaternion(WQ).multiplyScalar(l.l3 * ONE.x).add(V)
}
