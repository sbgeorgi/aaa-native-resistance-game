// How the beasts move beyond their clips, on the real GLBs: paws that stay put, lean and bend into turns, a wind-up that drops the
// body, a flinch from the side the blow came, knocked over and up again, and a fall toward where the killing blow sent it.
// Exits non-zero on the first broken rule.
const { T, CreatureActor, CritterActor, load } = require('./creature-load.cjs')

let fail = 0
const ok = (c, m) => {
  console.log((c ? 'ok   ' : 'FAIL ') + m)
  if (!c) fail++
}
const rest = { speed: 0, wind01: -1, dash01: -1, heavy: false, hurt: 0, hitDir: 0, stun: 0, dead01: -1, deadAge: -1, pitch: 0, roll: 0, dist: 5, leap: 0 }
const DT = 1 / 60
const step = (a, p = {}) => {
  a.seen = true
  a.pose(DT, { ...rest, ...p }, false)
  a.root.updateMatrixWorld(true)
}
// forward (-Z), right (+X)
const at = (a, bone) => bone.getWorldPosition(new T.Vector3()).sub(a.root.position)
const make = (model, frames = 40, p) => {
  const a = new CreatureActor(model)
  for (let i = 0; i < frames; i++) step(a, p)
  return a
}
// The highest of the body's own bones, a stand-in for how tall it stands
const tall = (a) => a.bones.spine.reduce((s, b) => s + at(a, b).y, 0) / a.bones.spine.length
// Which way the back points: +1 standing up, 0 on its side; x = the side it tipped to
const back = (a) => {
  const spine = a.bones.spine[a.bones.spine.length - 1]
  const now = spine.getWorldQuaternion(new T.Quaternion())
  const b = make({ scene: a.model.scene, clips: a.model.clips, meta: a.meta })
  return new T.Vector3(0, 1, 0).applyQuaternion(now.multiply(b.bones.spine[b.bones.spine.length - 1].getWorldQuaternion(new T.Quaternion()).invert()))
}
// The lowest skinned point (every third vertex), ground = 0
const lowest = (a) => {
  const v = new T.Vector3()
  let lo = Infinity
  a.root.updateMatrixWorld(true)
  a.root.traverse((o) => {
    if (!o.isSkinnedMesh) return
    o.skeleton.update()
    for (let i = 0; i < o.geometry.attributes.position.count; i += 3) lo = Math.min(lo, o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld).y)
  })
  return lo
}
const actor = (model, frames, p) => Object.assign(make(model, frames, p), { model })

;(async () => {
  for (const id of ['alano', 'hog', 'crocodile', 'jaguar']) {
    const model = await load(id)
    const h = model.meta.height
    ok(make(model).legs.length === 4 && make(model).tail.length >= 4, `${id}: four legs and a tail found by name`)

    // Planted paws: walking and running over ground at speeds the clips do not match exactly
    for (const speed of [0.9, 2.2]) {
      const a = make(model, 1)
      let prev = [],
        drift = 0,
        contacts = 0,
        slid = 0
      for (let i = 0; i < 240; i++) {
        a.root.position.z = -speed * i * DT
        step(a, { speed })
        const feet = a.legs.map((l) => ({ held: l.held && l.w > 0.99, p: l.c.getWorldPosition(new T.Vector3()) }))
        if (i > 60)
          feet.forEach((f, n) => {
            if (!f.held || !prev[n].held) return
            contacts++
            const d = Math.hypot(f.p.x - prev[n].p.x, f.p.z - prev[n].p.z)
            drift += d
            slid = Math.max(slid, d)
          })
        prev = feet
      }
      ok(contacts > 40 && drift / contacts < speed * DT * 0.25, `${id} at ${speed} m/s: a planted paw moves ${((drift / Math.max(1, contacts)) * 1000).toFixed(1)} mm a frame, the body ${(speed * DT * 1000).toFixed(0)} (${contacts} contacts)`)
    }

    // Into a turn: leans and bends to the inside
    const turned = (rate) => {
      const a = make(model, 1)
      let x = 0,
        z = 0,
        yaw = 0
      for (let i = 0; i < 60; i++) {
        yaw += rate * DT
        x += Math.sin(yaw) * 2 * DT
        z -= Math.cos(yaw) * 2 * DT
        a.root.position.set(x, 0, z)
        a.root.rotation.y = -yaw
        step(a, { speed: 2 })
      }
      return a.motion
    }
    const r = turned(2.5),
      l = turned(-2.5)
    ok(r.roll > 0.08 && l.roll < -0.08 && r.bend > 0.2 && l.bend < -0.2, `${id}: leans (${r.roll.toFixed(2)}) and bends (${r.bend.toFixed(2)}) into a turn, either way`)

    // The wind-up drops it, and the paws stay on the ground
    const still = make(model, 60),
      wound = make(model, 60, { wind01: 0.95 })
    ok(wound.flex.position.y < -0.08 * h && wound.flex.position.z > 0.04 * h, `${id}: crouches back before the strike (${(wound.flex.position.y / h).toFixed(2)} h)`)
    const feet = (a) => Math.min(...a.legs.map((leg) => at(a, leg.c).y))
    ok(feet(wound) > feet(still) - 0.06 * h, `${id}: paws do not sink in the crouch (${feet(still).toFixed(2)} -> ${feet(wound).toFixed(2)} m)`)

    // Every blow moves it away from where it came from
    const hit = (hitDir, stun) => {
      const a = make(model, 30)
      let x = 0,
        roll = 0
      for (let i = 0; i < 20; i++) {
        step(a, { hurt: Math.max(0, 1 - (i * DT) / 0.26), hitDir, stun: Math.max(0, stun - i * DT) })
        if (Math.abs(a.motion.x) > Math.abs(x)) x = a.motion.x
        if (Math.abs(a.motion.roll) > Math.abs(roll)) roll = a.motion.roll
      }
      return { x: x * h, roll }
    }
    const fromRight = hit(Math.PI / 2, 0.14),
      fromLeft = hit(-Math.PI / 2, 0.14),
      hard = hit(Math.PI / 2, 0.62)
    ok(fromRight.x < -0.03 * h && fromLeft.x > 0.03 * h && fromRight.roll < 0 && fromLeft.roll > 0, `${id}: a hit throws it away from its side (${fromRight.x.toFixed(3)} / ${fromLeft.x.toFixed(3)} m)`)
    ok(Math.abs(hard.x) > Math.abs(fromRight.x) * 1.4, `${id}: a heavy blow throws it further (${hard.x.toFixed(3)} m)`)

    // A poise break buckles it toward one side, still right way up; it struggles up before the stun ends
    const a = actor(model, 30)
    let low = 1,
      upright = 0
    for (let i = 0; i <= 125; i++) {
      const stun = Math.max(0, 2 - i * DT)
      step(a, { hurt: Math.max(0, 1 - (i * DT) / 0.26), hitDir: -Math.PI / 2, stun })
      if (i === 45) low = back(a).y
      if (i === 125) upright = back(a).y
    }
    ok(low > 0.7 && low < 0.97 && upright > 0.9 && a.motion.down === 0, `${id}: buckled (back ${low.toFixed(2)}) and up again (${upright.toFixed(2)})`)

    // No snap: the largest one-frame bone move as a killing blow lands stays small, from either side
    for (const from of [-1.5, 1.5]) {
      const s = actor(model, 30), bones = () => s.legs.flatMap((l) => [l.b, l.c]).concat([s.bones.head]).map((o) => (s.root.updateMatrixWorld(true), o.getWorldPosition(new T.Vector3())))
      const before = bones()
      step(s, { hurt: 1, hitDir: from, dead01: 0, deadAge: 0 })
      const jump = Math.max(...bones().map((p, i) => p.distanceTo(before[i])))
      ok(jump < 0.3 * h, `${id}: no snap as it dies, blow ${from} (${jump.toFixed(2)} m)`)
    }

    // Death: falls toward where the blow sent it, settles on the ground, stops posing
    for (const [from, to] of [[-Math.PI / 2, 1], [Math.PI / 2, -1]]) {
      const d = actor(model, 30)
      for (let i = 0; i <= 200; i++) {
        const age = i * DT
        step(d, { hurt: Math.max(0, 1 - age / 0.26), hitDir: from, dead01: Math.min(1, age / 0.6), deadAge: age })
      }
      const up = back(d)
      // croc dies belly up: judge it by the side it rolled over
      const side = id === 'crocodile' ? d.motion.side : Math.sign(up.x)
      ok(side === to && up.y < 0.4 && d.frozen, `${id}: a blow from ${from < 0 ? 'its left' : 'its right'} drops it to the ${to > 0 ? 'right' : 'left'} (back ${up.x.toFixed(2)}, ${up.y.toFixed(2)})`)
      ok(Math.abs(d.flex.position.y) < 0.02 * h, `${id}: settled, not left hanging (${d.flex.position.y.toFixed(3)} m)`)
      ok(lowest(d) > lowest(make(model)) - 0.1, `${id}: the corpse lies on the ground, not in it (${lowest(d).toFixed(2)} m)`)
    }
    // ...and carries the speed it had
    const run = actor(model, 1)
    for (let i = 0; i < 40; i++) {
      run.root.position.z = -3 * i * DT
      step(run, { speed: 3 })
    }
    for (let i = 0; i <= 60; i++) step(run, { dead01: Math.min(1, (i * DT) / 0.6), deadAge: i * DT, hitDir: 0.4 })
    ok(run.motion.z * h < -0.2, `${id}: killed at a run, it carries on ${(-run.motion.z * h).toFixed(2)} m`)
    ok(a.moved.every((b) => Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w)), `${id}: no NaN in any bone`)

    // Nothing piles up on a bone the clip holds still: minutes of the same crouch end where one second did
    const held = make(model, 60, { wind01: 0.5 }),
      q = held.bones.jaw.quaternion.clone()
    for (let i = 0; i < 600; i++) step(held, { wind01: 0.5 })
    ok(held.bones.jaw.quaternion.angleTo(q) < 0.02, `${id}: a held pose does not wind the bones up`)

    // A head that looks: the hero off to the right turns it right
    const look = make(model, 60, { hitDir: 0.9 }),
      ahead = make(model, 60)
    ok(look.motion.head > 0.5 && at(look, look.bones.head).x > at(ahead, ahead.bones.head).x + 0.01, `${id}: the head follows the hero`)
  }

  // The beasts built in code: shoved by a blow, on their backs after a poise break and up again, thrown over by the killing blow
  for (const name of ['Land crab', 'Giant crab', 'Cave bat', 'Boa']) {
    const run = (frames, p) => {
      const a = new CritterActor(name)
      for (let i = 0; i < 30; i++) step(a)
      for (let i = 0; i < frames; i++) step(a, p(i * DT))
      return a
    }
    const hurt = (t) => Math.max(0, 1 - t / 0.26)
    const hit = run(6, (t) => ({ hurt: hurt(t), hitDir: Math.PI / 2, stun: 0.14 - t }))
    ok(hit.motion.x < -0.02, `${name}: shoved away from the blow (${hit.motion.x.toFixed(2)})`)
    const flat = (t) => ({ hurt: hurt(t), hitDir: -Math.PI / 2, stun: Math.max(0, 2 - t) })
    const down = run(45, flat),
      up = run(150, flat)
    ok(down.motion.down > 0.6 && up.motion.down === 0, `${name}: knocked over (${down.motion.down.toFixed(2)}) and up again`)
    const dead = (from) => run(60, (t) => ({ hitDir: from, hurt: hurt(t), dead01: Math.min(1, t / 0.6), deadAge: t }))
    ok(dead(-Math.PI / 2).motion.side === 1 && dead(Math.PI / 2).motion.side === -1, `${name}: the killing blow picks the side it falls to`)
    if (up.kind.legs.length) {
      // standing again, level: the back is up
      const shell = (a) => new T.Vector3(0, 1, 0).applyQuaternion(a.bones[a.kind.shell].quaternion).y
      ok(shell(down) < -0.3 && shell(up) > 0.9, `${name}: on its back (${shell(down).toFixed(2)}), then right way up (${shell(up).toFixed(2)})`)
    }
  }

  // Swimmers bank into a turn and beat harder the faster they go
  for (const id of ['shark', 'barracuda', 'moray', 'octopus', 'oldtooth']) {
    const model = await load(id)
    const a = make(model, 1)
    let yaw = 0
    for (let i = 0; i < 60; i++) {
      yaw += 1.5 * DT
      a.root.position.x += Math.sin(yaw) * 3 * DT
      a.root.position.z -= Math.cos(yaw) * 3 * DT
      a.root.rotation.y = -yaw
      step(a, { speed: 3 })
    }
    ok(a.motion.roll > 0.15 && a.motion.phase > 3 && a.legs.length === 0, `${id}: banks ${a.motion.roll.toFixed(2)} rad into the turn`)
    ok(a.moved.every((b) => Number.isFinite(b.quaternion.x + b.quaternion.w)), `${id}: no NaN under way`)
  }

  if (fail) {
    console.log(`creature-motion-check: ${fail} FAILED`)
    process.exit(1)
  }
  console.log('creature-motion-check: all passed')
})()
