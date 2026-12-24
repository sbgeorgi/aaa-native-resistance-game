import * as T from 'three'
import type { Actor } from './actor'
import { turnOf } from './moves'
import { clamp } from './physics'

// The villagers' things (tools/kiln/examples/tideborn/village_props.py). Call dressActivity() after actor.pose(): things in the hands are
// placed from where the palms really are, so they move with whatever loop the body plays; things on the ground stand on the root's floor.

type Item = { o: T.Object3D; w: number; on: boolean; ground: boolean; at: T.Vector3; q: T.Quaternion }
type Set_ = { items: Map<string, Item>; t: number }
const dressed = new WeakMap<Actor, Set_>()
const L = new T.Vector3(), R = new T.Vector3(), M = new T.Vector3(), D = new T.Vector3(), E = new T.Vector3(), TIP = new T.Vector3()
const Y = new T.Vector3(0, 1, 0), TURN = new T.Quaternion().setFromAxisAngle(Y, Math.PI), INV = new T.Quaternion()

// The small things the kit has no model for
const made = (g: T.BufferGeometry, color: number, opacity = 1) => {
  const m = new T.MeshStandardMaterial({ color, roughness: 0.9, transparent: opacity < 1, opacity, depthWrite: opacity === 1 })
  g.userData.sharedAsset = m.userData.sharedAsset = true
  return new T.Mesh(g, m)
}
const OWN: Record<string, T.Mesh> = {
  Line: made(new T.BoxGeometry(0.012, 1, 0.012), 0xd8cfb4),
  Float: made(new T.SphereGeometry(0.045, 8, 6), 0xd2452a),
  Blade: made(new T.BoxGeometry(0.035, 0.46, 0.085), 0xcfd2cc),
  Shuttle: made(new T.BoxGeometry(0.2, 0.035, 0.05), 0x8a5a32),
  Fruit: made(new T.SphereGeometry(0.065, 10, 8), 0xd9641e),
  Dust: made(new T.SphereGeometry(0.16, 8, 6).scale(1, 0.5, 1), 0xcbb083, 0.45),
}

// Looked up once a body; not kept in userData, which clone() would turn into JSON
const palms = { L: new WeakMap<T.Object3D, T.Object3D>(), R: new WeakMap<T.Object3D, T.Object3D>() }
// The fist, a little below and ahead of the wrist joint, in the root's space
function grip(actor: Actor, side: 'L' | 'R', out: T.Vector3) {
  let palm = palms[side].get(actor.figure)
  if (!palm) palms[side].set(actor.figure, (palm = actor.figure.getObjectByName('Palm' + side)!))
  palm.updateWorldMatrix(true, false)
  return actor.root.worldToLocal(out.set(0, -0.07, -0.015).applyMatrix4(palm.matrixWorld))
}

// Who is being dressed now (module state, so nothing is made per frame)
let set: Set_, who: Actor, kit: T.Group, s = 1, moving = false

// One clone per actor, made the first time it is needed
function item(id: string, node = id, parent: T.Object3D = who.root) {
  let it = set.items.get(id)
  if (!it) {
    const source = OWN[node] ?? kit.getObjectByName(node)
    if (!source) return
    const o = source.clone()
    o.traverse((m) => { if (m instanceof T.Mesh) { m.castShadow = true; m.receiveShadow = true } })
    parent.add(o)
    set.items.set(id, (it = { o, w: 0, on: false, ground: false, at: new T.Vector3(), q: new T.Quaternion() }))
  }
  it.on = true
  return it
}
const take = (id: string, node?: string, parent?: T.Object3D) => item(id, node, parent)?.o
// a thing on the ground, x to the right and `ahead` in front; `turned` shows its carved front to whoever faces the villager
function stand(id: string, x: number, ahead: number) {
  if (moving) return
  const it = item(id)
  if (!it) return
  it.ground = true
  it.o.position.set(x * s, 0, -ahead * s)
  it.o.quaternion.copy(TURN)
  return it.o
}
// a thing whose own +Y is laid along `dir`, its pivot at `at` (root space)
function hold(id: string, node: string, at: T.Vector3, dir: T.Vector3, spin?: T.Quaternion) {
  const o = take(id, node)
  if (!o) return
  o.position.copy(at)
  o.quaternion.setFromUnitVectors(Y, E.copy(dir).normalize())
  if (spin) o.quaternion.multiply(spin)
  return o
}
// full size of a thing; what is drawn is that times its grow-in
const scaled = (o: T.Object3D | undefined, x: number, y = x) => o && ((o.userData.full ??= new T.Vector3()) as T.Vector3).set(x, y, x)

export function dressActivity(actor: Actor, act: string | undefined, t: number, from: T.Group | undefined) {
  if (!from) return
  let mine = dressed.get(actor)
  if (!mine) {
    if (!act) return
    dressed.set(actor, (mine = { items: new Map(), t }))
  }
  const dt = clamp(t - mine.t, 0, 0.1)
  set = mine; who = actor; kit = from; s = actor.figure.scale.x; moving = Math.hypot(actor.velocity.x, actor.velocity.z) > 0.35
  set.t = t
  set.items.forEach((i) => (i.on = false))
  if (actor.ragdoll) act = undefined

  if (act) {
    grip(actor, 'L', L); grip(actor, 'R', R); M.addVectors(L, R).multiplyScalar(0.5)
  }
  const carryWood = ((actor.root.userData.folk as number | undefined) ?? 0) % 3 === 1
  switch (act) {
    case 'pound': {
      scaled(stand('Mortar', 0, 0.4), s)
      // one pestle through both fists, always aimed into the mouth of the mortar
      D.set(M.x, M.y - 0.2 * s, M.z + 0.4 * s).normalize()
      if (D.y < 0.6) D.set(D.x, 0.6, D.z).normalize()
      scaled(hold('Pestle', 'Pestle', E.copy(M).addScaledVector(D, 0.13 * s), D), s)
      break
    }
    case 'sweep': {
      // brush on the ground ahead of the hands, handle up through them; it swings wider than the hands do
      TIP.set(M.x * 2.3, 0.01, M.z - 0.5 * s)
      D.subVectors(M, TIP)
      scaled(hold('Broom', 'Broom', TIP, D), s, clamp((D.length() + 0.2 * s) / 1.2, 0.75 * s, 1.15 * s))
      // a puff where each stroke runs out
      const u = turnOf(t, actor.seed, 1.7) % 1, puff = clamp(1 - Math.abs(u - 0.55) / 0.2)
      if (puff > 0) {
        const o = take('Dust')
        o?.position.set(TIP.x - 0.18 * s, 0.08 * s + (u - 0.35) * 0.3, TIP.z)
        scaled(o, s * (0.4 + puff))
      }
      break
    }
    case 'drum': {
      scaled(stand('Drum', 0, 0.66), s)
      // a stick in each fist, the wrists flicking in turn
      const beat = Math.sin(t * 7.5)
      D.set(-0.13 * s, (0.37 + Math.max(0, beat) * 0.3) * s, -0.62 * s).sub(L)
      scaled(hold('StickL', 'DrumStick', L, D), s)
      D.set(0.13 * s, (0.37 + Math.max(0, -beat) * 0.3) * s, -0.62 * s).sub(R)
      scaled(hold('StickR', 'DrumStick', R, D), s)
      break
    }
    case 'weave': {
      scaled(stand('Loom', 0, 0.54), s)
      scaled(stand('Basket', 0.62, 0.2), s * 0.8)
      // the shuttle goes through from one hand to the other and back
      const o = take('Shuttle')
      o?.position.lerpVectors(L, R, 0.5 - 0.5 * Math.cos((turnOf(t, actor.seed, 4.2) % 1) * Math.PI * 4))
      scaled(o, s)
      break
    }
    case 'sharpen': {
      // a blade held at both ends, stroked out and back over the whetstone
      scaled(stand('Whetstone', 0, 0.43), s)
      D.subVectors(R, L)
      scaled(hold('Blade', 'Blade', M, D), s)
      break
    }
    case 'kneel':
      scaled(stand('Basket', 0.12, 0.66), s)
      break
    case 'gather': {
      scaled(stand('Basket', -0.24, 0.48), s)
      // picked low, looked at, carried over to the basket
      const u = turnOf(t, actor.seed, 4.6) % 1
      if (u > 0.4 && u < 0.9) {
        const o = take('Fruit')
        o?.position.set(R.x, R.y - 0.04 * s, R.z)
        scaled(o, s)
      }
      break
    }
    case 'fish': {
      D.set(-0.1, 0.5, -0.87)
      const rod = hold('Rod', 'Rod', R, D, TURN)
      scaled(rod, s)
      if (rod) {
        // the line drops from the tip to a float that bobs, and now and then is pulled under
        const u = turnOf(t, actor.seed, 9) % 1, pull = u > 0.55 && u < 0.64 ? 0.14 : 0
        E.set(0, 1.75 * s, 0.13 * s).applyQuaternion(rod.quaternion).add(R)
        const float = take('Float')
        float?.position.set(E.x, 0.03 + Math.sin(t * 2.6) * 0.03 - pull, E.z)
        scaled(float, s)
        const drop = Math.max(0.3, E.y - (float?.position.y ?? 0))
        const line = take('Line')
        line?.position.set(E.x, E.y - drop / 2, E.z)
        scaled(line, 1, drop)
      }
      scaled(stand('Basket', -0.55, 0.2), s * 0.8)
      const fish = stand('Fish', -0.55, 0.2)
      fish?.position.setY(0.26 * s)
      fish?.rotation.set(0, 0.6, 1.45)
      scaled(fish, s)
      break
    }
    case 'carry': {
      // the load rides on top of the fists
      const o = take(carryWood ? 'Bundle' : 'Basket')
      o?.position.set(M.x, M.y + (carryWood ? 0.1 : -0.02) * s, M.z + 0.03 * s)
      o?.quaternion.identity()
      scaled(o, s)
      break
    }
    case 'jar': {
      // on the head, the raised hand steadying it
      const skull = actor.figure.getObjectByName('Skull')!
      const o = take('Jar', 'Jar', skull)
      o?.position.set(0, 0.2, 0.02)
      scaled(o, 1)
      break
    }
    case 'sit': {
      // a duho under the seat, cut to the height the body sits at
      const hips = actor.figure.getObjectByName('Hips')!
      hips.updateWorldMatrix(true, false)
      actor.root.worldToLocal(D.setFromMatrixPosition(hips.matrixWorld))
      if (D.y < 0.55 * s) {
        const o = stand('Stool', 0, 0)
        o?.position.set(D.x, 0, D.z + 0.04 * s)
        scaled(o, s * 0.95, s * clamp((D.y / s - 0.07) / 0.19, 0.4, 1.3))
      }
      break
    }
  }

  // things grow in and shrink away as the pose blends, never pop; what stood on the ground stays where it was set down
  const root = actor.root
  root.updateWorldMatrix(true, false)
  set.items.forEach((i) => {
    if (i.ground) {
      if (i.on) { root.localToWorld(i.at.copy(i.o.position)); i.q.multiplyQuaternions(root.quaternion, i.o.quaternion) }
      else { root.worldToLocal(i.o.position.copy(i.at)); i.o.quaternion.multiplyQuaternions(INV.copy(root.quaternion).invert(), i.q) }
    }
    i.w = clamp(i.w + (i.on ? dt : -dt) / 0.25)
    i.o.visible = i.w > 0.02
    const full = i.o.userData.full as T.Vector3 | undefined
    if (full) i.o.scale.copy(full).multiplyScalar(i.w * i.w * (3 - 2 * i.w))
  })
}
