import * as T from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'

// The bones the procedural layer moves on each forge beast, on top of its clips: legs (hip, knee, ankle) it plants, the tail chain
// behind, the side its death clip falls to. Names are the GLB's as three reads them.
export type RigSpec = { legs: string[][]; tail: string[]; falls: -1 | 1; swim?: boolean; onBack?: boolean; reach: number }
const chain = (stem: string, n: number) => Array.from({ length: n }, (_, i) => stem + (i + 1))
const sides = (l: string[], r: string[]) => [l, r]
export const RIGS: Record<string, RigSpec> = {
  alano: { legs: [...sides(['FUL', 'FLL', 'FPL'], ['FUR', 'FLR', 'FPR']), ...sides(['HUL', 'HLL', 'HML'], ['HUR', 'HLR', 'HMR'])], tail: chain('Tail', 4), falls: -1, reach: 0.45 },
  hog: {
    legs: [...sides(['clavicleL', 'frontLwrL', 'frontHorselinkL'], ['clavicleR', 'frontLwrR', 'frontHorselinkR']), ...sides(['rearLwrL', 'rearLegL_02', 'rearHorselinkL'], ['rearLwrR', 'rearLegR_02', 'rearHorselinkR'])],
    tail: ['tail_01', 'tail3', 'tail_03', 'tail4'], falls: -1, reach: 0.55,
  },
  crocodile: { legs: [...sides(['FrontLUpper', 'FrontLLower', 'FrontLFoot'], ['FrontRUpper', 'FrontRLower', 'FrontRFoot']), ...sides(['HindLUpper', 'HindLLower', 'HindLFoot'], ['HindRUpper', 'HindRLower', 'HindRFoot'])], tail: chain('Tail', 5), falls: -1, onBack: true, reach: 1.2 },
  jaguar: { legs: [...sides(['frontUprL', 'frontLwrL', 'frontHorselinkL'], ['frontUprR', 'frontLwrR', 'frontHorselinkR']), ...sides(['rearUprL', 'rearLwrL', 'rearHorselinkL'], ['rearUprR', 'rearLwrR', 'rearHorselinkR'])], tail: ['tail_01', 'tail1', 'tail2', 'tail3', 'tail4'], falls: 1, reach: 0.75 },
  barracuda: { legs: [], tail: chain('Tail', 4), falls: -1, swim: true, reach: 0 },
  moray: { legs: [], tail: chain('Body', 12), falls: -1, swim: true, reach: 0 },
  shark: { legs: [], tail: chain('Tail', 7), falls: -1, swim: true, reach: 0 },
  octopus: { legs: [], tail: [], falls: -1, swim: true, reach: 0 },
  oldtooth: { legs: [], tail: chain('Tail', 7), falls: -1, swim: true, reach: 0 },
}

const Q = new T.Quaternion(),
  P = new T.Quaternion(),
  R = new T.Quaternion(),
  AXIS = new T.Vector3(),
  A = new T.Vector3(),
  B = new T.Vector3(),
  C = new T.Vector3(),
  U = new T.Vector3(),
  V = new T.Vector3()

// Turn a bone about an axis given in `frame` (the creature's own: x right, y up, z back), through the bone's pivot
export function turnBone(bone: T.Object3D | undefined, frame: T.Object3D, x: number, y: number, z: number, angle: number) {
  if (!bone?.parent || !angle) return
  AXIS.set(x, y, z).applyQuaternion(frame.getWorldQuaternion(Q))
  AXIS.applyQuaternion(bone.parent.getWorldQuaternion(P).invert())
  bone.quaternion.premultiply(R.setFromAxisAngle(AXIS, angle))
}

// Apply a world rotation to a bone, in place
function spin(bone: T.Object3D, world: T.Quaternion) {
  bone.parent!.getWorldQuaternion(P)
  bone.quaternion.premultiply(R.copy(P).invert().multiply(world).multiply(P))
  bone.updateWorldMatrix(false, true)
}

export type Leg = {
  a: T.Object3D
  b: T.Object3D
  c: T.Object3D
  rest: number // the ankle's height standing
  clip: T.Vector3 // where the clip put the ankle this frame (world), and its turn
  turn: T.Quaternion
  lock: T.Vector3
  held: boolean
  w: number
}

export function legsOf(body: T.Object3D, spec: RigSpec | undefined, frame: T.Object3D): Leg[] {
  frame.updateWorldMatrix(true, true)
  return (spec?.legs ?? []).flatMap((names) => {
    const [a, b, c] = names.map((n) => body.getObjectByName(n))
    if (!a || !b || !c) return []
    return [{ a, b, c, rest: frame.worldToLocal(c.getWorldPosition(new T.Vector3())).y, clip: new T.Vector3(), turn: new T.Quaternion(), lock: new T.Vector3(), held: false, w: 0 }]
  })
}

// Remember where the clip has the feet, before the body is moved over them
export function sampleLegs(legs: Leg[]) {
  for (const l of legs) {
    l.c.getWorldPosition(l.clip)
    l.c.getWorldQuaternion(l.turn)
  }
}

// Put the feet back where the clip had them, and while one is down and the animal is moving, where it first touched the ground:
// that is what stops the skating when the clip's stride is not exactly the ground covered. `ground` = the tilted ground frame,
// `stride` = false lets every foot go (airborne, down). `paw` lifts and drags one forefoot in the hog's tell.
export function plantLegs(legs: Leg[], ground: T.Object3D, height: number, dt: number, stride: boolean, paw: { k: number; t: number; back: T.Vector3 } | undefined) {
  for (let n = 0; n < legs.length; n++) {
    const l = legs[n]
    const down = stride && ground.worldToLocal(V.copy(l.clip)).y < l.rest + 0.04 * height
    const size = height * ground.getWorldScale(U).y
    if (down && !l.held && l.w < 0.05) l.lock.copy(l.clip)
    l.held = down && Math.hypot(l.lock.x - l.clip.x, l.lock.z - l.clip.z) < 0.22 * size
    l.w = Math.max(0, Math.min(1, l.w + (l.held ? dt * 18 : -dt * 12)))
    const goal = C.copy(l.clip)
    goal.x += (l.lock.x - l.clip.x) * l.w
    goal.z += (l.lock.z - l.clip.z) * l.w
    if (paw && n === 1) {
      goal.y += paw.k * size * 0.2 * Math.max(0, Math.sin(paw.t * 13))
      goal.addScaledVector(paw.back, paw.k * size * 0.16 * Math.max(0, -Math.cos(paw.t * 13)))
    }
    reach(l, goal)
  }
}

// Two bones to a goal: open the knee to the right length, then swing the hip
function reach(l: Leg, goal: T.Vector3) {
  l.a.getWorldPosition(A)
  l.b.getWorldPosition(B)
  l.c.getWorldPosition(U)
  if (U.distanceToSquared(goal) > 1e-7) {
    const a = A.distanceTo(B),
      b = B.distanceTo(U),
      d = Math.max(Math.abs(a - b) + 1e-4, Math.min((a + b) * 0.999, A.distanceTo(goal)))
    V.subVectors(A, B).normalize()
    U.sub(B).normalize()
    const now = Math.acos(Math.max(-1, Math.min(1, V.dot(U)))),
      want = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b))))
    AXIS.crossVectors(V, U)
    if (AXIS.lengthSq() > 1e-8) spin(l.b, Q.setFromAxisAngle(AXIS.normalize(), want - now))
    l.c.getWorldPosition(U).sub(A).normalize()
    V.copy(goal).sub(A).normalize()
    spin(l.a, Q.setFromUnitVectors(U, V))
  }
  // the paw keeps the clip's turn, however the leg above it moved
  l.c.parent!.getWorldQuaternion(P)
  l.c.quaternion.copy(P.invert().multiply(l.turn))
  l.c.updateWorldMatrix(false, true)
}

// The same clip to the other side: every node takes its twin's turn, reflected left to right. Twins are found by where they
// sit in the bind pose, so any naming works. Built once per clip; flipping the whole body instead snaps the pose in one frame.
const mirrors = new WeakMap<T.AnimationClip, T.AnimationClip>()
export function mirrored(model: T.Object3D, clip: T.AnimationClip) {
  let out = mirrors.get(clip)
  if (out) return out
  const root = cloneSkinned(model), nodes: T.Object3D[] = []
  root.updateMatrixWorld(true)
  root.traverse((o) => { if (o !== root) nodes.push(o) }) // parents come before children
  const depth = (o: T.Object3D): number => (o.parent && o !== root ? 1 + depth(o.parent) : 0)
  const at = nodes.map((o) => o.getWorldPosition(new T.Vector3())), bind = nodes.map((o) => o.getWorldQuaternion(new T.Quaternion()))
  const rootQ = root.getWorldQuaternion(new T.Quaternion()), rootAt = root.getWorldPosition(new T.Vector3())
  const size = nodes.map((o) => o.getWorldScale(new T.Vector3()).x)
  const twin = nodes.map((o, i) => {
    const want = new T.Vector3(-at[i].x, at[i].y, at[i].z), d = depth(o)
    let best = i, gap = Math.abs(at[i].x) < 1e-3 ? 0 : Infinity
    nodes.forEach((n, k) => { if (depth(n) === d && at[k].distanceTo(want) < gap) { gap = at[k].distanceTo(want); best = k } })
    return best
  })
  const keyed = (i: number, what: string) => clip.tracks.some((t) => t.name === `${nodes[i].name}.${what}`)
  const turns = nodes.map((o, i) => !!o.name && (keyed(i, 'quaternion') || keyed(twin[i], 'quaternion')))
  const moves = nodes.map((o, i) => !!o.name && (keyed(i, 'position') || keyed(twin[i], 'position')))
  const times = Array.from(new Set(clip.tracks.flatMap((t) => Array.from(t.times)))).sort((a, b) => a - b)
  const q = nodes.map(() => [] as number[]), p = nodes.map(() => [] as number[])
  const mixer = new T.AnimationMixer(root), action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  const world = nodes.map(() => new T.Quaternion()), place = nodes.map(() => new T.Vector3()), inv = new T.Quaternion(), v = new T.Vector3(), local = new T.Quaternion()
  for (const time of times) {
    mixer.setTime(time)
    root.updateMatrixWorld(true)
    const now = nodes.map((o) => o.getWorldQuaternion(new T.Quaternion())), here = nodes.map((o) => o.getWorldPosition(new T.Vector3()))
    nodes.forEach((o, i) => {
      const k = twin[i], up = nodes.indexOf(o.parent!), pq = up < 0 ? rootQ : world[up], pp = up < 0 ? rootAt : place[up], ps = up < 0 ? 1 : size[up]
      if (moves[i]) place[i].copy(here[k]).sub(at[k]).multiply(v.set(-1, 1, 1)).add(at[i])
      else place[i].copy(o.position).multiplyScalar(ps).applyQuaternion(pq).add(pp)
      if (turns[i]) { // the twin's turn away from its bind pose, seen in the mirror
        local.copy(now[k]).multiply(inv.copy(bind[k]).invert())
        local.y = -local.y; local.z = -local.z
        world[i].copy(local).multiply(bind[i])
        q[i].push(...local.copy(inv.copy(pq).invert()).multiply(world[i]).toArray())
      } else world[i].copy(pq).multiply(o.quaternion)
      if (moves[i]) p[i].push(...v.copy(place[i]).sub(pp).applyQuaternion(inv.copy(pq).invert()).divideScalar(ps).toArray())
    })
  }
  mixer.stopAllAction()
  const tracks: T.KeyframeTrack[] = []
  nodes.forEach((o, i) => {
    if (turns[i]) tracks.push(new T.QuaternionKeyframeTrack(`${o.name}.quaternion`, times, q[i]))
    if (moves[i]) tracks.push(new T.VectorKeyframeTrack(`${o.name}.position`, times, p[i]))
  })
  mirrors.set(clip, (out = new T.AnimationClip(`${clip.name}-other`, clip.duration, tracks)))
  return out
}
