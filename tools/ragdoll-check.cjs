// Falls: the velocity a felling blow gives each joint and what the ragdoll makes of it, then the drawn body getting up again.
const path = require('node:path'), assert = require('node:assert/strict'), { buildSync } = require('esbuild'), T = require('three')
const load = (file) => {
  const out = buildSync({ entryPoints: [path.join(__dirname, '../src/game', file)], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three'], logLevel: 'error' })
  const mod = { exports: {} }
  Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}
const { Ragdoll, fallVelocity } = load('physics.ts'), { Actor } = load('actor.ts')
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
// standing, facing -Z, in RAG order: hips chest head, left arm, right arm, left leg, right leg
const stand = () => [[0, .95, 0], [0, 1.43, 0], [0, 1.69, 0], [-.2, 1.4, 0], [-.25, 1.11, 0], [-.27, .86, -.05], [.2, 1.4, 0], [.25, 1.11, 0], [.27, .86, -.05], [-.11, .92, 0], [-.12, .5, -.03], [-.12, .09, 0], [.11, .92, 0], [.12, .5, -.03], [.12, .09, 0]].map((v) => V(...v))
const floor = () => 0
const fall = (zone, speed, seed = 0, wx = 0, wz = 1, frames = 180) => {
  const r = new Ragdoll()
  r.begin(stand(), fallVelocity(wx, wz, zone, speed, 1.1, V(), seed), 1, seed)
  let high = 0, low = 9, rest = -1
  for (let f = 0; f < frames; f++) {
    r.step(1 / 60, floor, [])
    r.tether(0, 0, .9)
    high = Math.max(high, r.p[0].y)
    for (const p of r.p) low = Math.min(low, p.y)
    if (rest < 0 && r.still > .4) rest = (f + 1) / 60
  }
  const feet = V().copy(r.p[11]).add(r.p[14]).multiplyScalar(.5), lie = V().copy(r.p[2]).sub(feet)
  return { r, high, low, rest, length: Math.hypot(lie.x, lie.z), heading: Math.atan2(lie.x, lie.z), travel: Math.hypot(r.p[0].x, r.p[0].z), face: r.facing(V()).y }
}
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
const n = (x) => x.toFixed(2)

for (const zone of [undefined, 'top', 'left', 'right', 'low', 'thrust'])
  for (const speed of [3, 3.8])
    for (const seed of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const a = fall(zone, speed, seed), at = `${zone ?? 'plain'} ${speed} seed ${seed}`
      assert.ok(a.travel <= .95, `${at}: hips travel ${n(a.travel)} m`)
      assert.ok(a.low > 0, `${at}: a joint went through the floor (${n(a.low)})`)
      assert.ok(a.high <= 1.3, `${at}: hips thrown ${n(a.high)} m up`)
      assert.ok(a.rest > 0, `${at}: still moving after 3 s`)
      // at rest nothing creeps or shivers
      const before = a.r.p.map((p) => p.clone())
      for (let f = 0; f < 60; f++) a.r.step(1 / 60, floor, [])
      assert.ok(Math.max(...a.r.p.map((p, i) => p.distanceTo(before[i]))) < .005, `${at}: jitters at rest`)
    }
for (const seed of [0, 1, 2, 3, 4, 5]) {
  for (const zone of [undefined, 'thrust']) assert.ok(fall(zone, 3, seed).length >= 1.2, `${zone ?? 'plain'} seed ${seed}: lies in a bundle, ${n(fall(zone, 3, seed).length)} m head to feet`)
  const l = fall('left', 3, seed), r = fall('right', 3, seed)
  assert.ok(turn(l.heading, r.heading) >= .5, `left and right end alike (${n(l.heading)}, ${n(r.heading)} rad, seed ${seed})`)
  assert.ok(fall('low', 3, seed).face > 0, `seed ${seed}: a sweep lands the body on its back (${n(fall('low', 3, seed).face)})`)
}
{ // the same blow twice does not look the same, and the same seed always does
  const a = fall('thrust', 3, 1), b = fall('thrust', 3, 2), c = fall('thrust', 3, 1), far = (x, y) => Math.max(...x.r.p.map((p, i) => p.distanceTo(y.r.p[i])))
  assert.ok(far(a, b) > .15, `two blows fall alike (${n(far(a, b))} m)`)
  assert.equal(far(a, c), 0, 'a fall is repeatable')
}
{ // a tether moves the body and keeps its speed
  const r = new Ragdoll()
  r.begin(stand(), fallVelocity(1, 0, undefined, 3.8, 1.1, V(9, 0, 0)), 1)
  for (let f = 0; f < 6; f++) r.step(1 / 60, floor, [])
  const speed = r.speed, x = r.p[0].x
  r.tether(x - 2, r.p[0].z, .9)
  assert.ok(Math.abs(r.speed - speed) < 1e-9 && Math.abs(r.p[0].x - (x - 1.1)) < 1e-9, `tether changed the speed or place (${n(r.speed)} from ${n(speed)})`)
}

// The drawn body: it does not sink as it falls, and getting up starts where and how it lies
const model = () => {
  const g = new T.Group()
  const mk = (name, x, y) => { const m = new T.Mesh(new T.BoxGeometry(.1, .1, .1), new T.MeshStandardMaterial()); m.name = name; m.position.set(x, y, 0); g.add(m) }
  mk('Torso', 0, .943); mk('Chest', 0, 1.15); mk('Head', 0, 1.476)
  for (const [s, x] of [['L', -1], ['R', 1]]) { mk('Arm' + s, .237 * x, 1.361); mk('Elbow' + s, .25 * x, 1.2); mk('Hand' + s, .28 * x, 1.055); mk('Leg' + s, .095 * x, .883); mk('Foot' + s, .095 * x, .474) }
  return g
}
const world = (a, name) => { a.root.updateMatrixWorld(true); return a.root.getObjectByName(name).getWorldPosition(V()) }
const BONES = ['Hips', 'Skull', 'PalmL', 'PalmR', 'ShinL', 'ShinR', 'AnkleL', 'AnkleR']
for (const zone of ['thrust', 'left', 'right', 'top', 'low'])
  for (const id of [1, 2, 3]) {
    const a = new Actor(model(), new T.Scene(), new T.Texture(), 1), opts = { fall: zone === 'top' ? Math.PI : zone === 'low' ? 0 : 1.1, hitZone: zone, inBattle: true, attack: true, id, force: 3, floor }
    let t = 0, down = 2, low = 9
    const step = () => { a.root.position.set(0, 0, 0); a.pose(1 / 60, t, 0, 0, { ...opts, down, stun: down }); t += 1 / 60; down = Math.max(0, down - 1 / 60) }
    for (let i = 0; i < 20; i++) a.pose(1 / 60, t += 1 / 60, 0, 0, { floor })
    while (down > .62) { step(); low = Math.min(low, ...BONES.map((b) => world(a, b).y)) }
    const lay = BONES.map((b) => world(a, b))
    step()
    const jump = Math.max(...BONES.map((b, i) => world(a, b).distanceTo(lay[i])))
    assert.ok(low > -.06, `${zone} ${id}: a limb through the ground (${n(low)} m)`)
    assert.ok(jump < .3, `${zone} ${id}: the get-up jumps ${n(jump)} m from where the body lay`)
    while (down > 0) step()
    for (let i = 0; i < 60; i++) step()
    assert.ok(world(a, 'Skull').y > 1.2 && Math.hypot(world(a, 'Hips').x, world(a, 'Hips').z) < .2, `${zone} ${id}: not back up on its marker`)
  }

// An island has thousands of obstacles: far ones change nothing and are looked at once a frame, not once per point and step
{
  let reads = 0
  const { part } = load('solids.ts'), wall = part(.3, .9, 0, 0, .4, 0, -99, 2), far = Array.from({ length: 3000 }, (_, i) => Object.defineProperty(part(40, 40, 0, 0, 1, 0, -99, 9), 'x', { get() { reads++; return 40 + i } }))
  const run = (solids) => {
    const r = new Ragdoll()
    r.begin(stand(), fallVelocity(0, 1, 'head', 4, 1.1, V(), 1), 1, 1)
    for (let f = 0; f < 60; f++) r.step(1 / 60, floor, solids)
    return r.p.map((p) => p.toArray())
  }
  const bare = run([]), alone = run([wall])
  assert.notDeepEqual(alone, bare, 'a wall in the way is still felt')
  assert.deepEqual(run([wall, ...far]), alone, 'obstacles far away change nothing')
  assert.ok(reads <= 60 * 3000, `far obstacles read ${reads} times in 60 frames`)
}

console.log('Falls follow the blow: each joint its own way, no two alike, held near its place, at rest without a shiver, up again from where it lies.')
