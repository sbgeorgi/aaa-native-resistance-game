// Permanence (0.16): a defeated foe stays on the ground and sinks out later; the fight itself ends on the same frame as before.
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript'), assert = require('node:assert/strict')
const { buildSync } = require('esbuild')
const T = require('three')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { angle } = require('../src/game/world.ts')
const { fallOf, bodyHold, bodySink } = require('../src/game/combat.ts')
class TestInput {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1
  keys = new Set(); press = new Set(); release = new Set()
  holding(key) { return this.keys.has(key) }
  hit(key) { return this.press.delete(key) }
  lifted(key) { return this.release.delete(key) }
  up(key) { this.keys.delete(key); this.release.add(key) }
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() }
  clean() { this.press.clear(); this.release.clear() }
}
const gauntlet = () => {
  const s = new Simulation(fieldJourney('gauntlet', 'Balanced'), new TestInput(), () => {}, 'gauntlet')
  s.paused = false
  s.field.done = true // the bodies are under test, not the trial's next wave or its end
  return s
}
const advance = (s, seconds, dt = 0.1) => { for (let n = 0; n < Math.round(seconds / dt); n++) s.update(dt) }
const killAll = (s) => { for (const m of s.combat.mobs) s.combat.hit(m, 1e6, 2, angle(s.j, m)) }

// 1. Three foes die: the fight is over on the next update exactly as before, and three bodies lie where they fell
{
  const s = gauntlet(), c = s.combat
  assert.equal(c.mobs.length, 3)
  let finished = 0
  const finish = s.finish.bind(s)
  s.finish = (...a) => { finished++; return finish(...a) }
  const done = s.j.done, expected = (c.mode === 'quest' || c.mode === 'naval') && c.stepId === `${s.j.mission}:${s.j.beat}` ? 1 : 0
  const spots = c.mobs.map((m) => [m.x, m.z, m.name])
  killAll(s)
  assert.equal(c.bodies.length, 3, 'bodies exist from the killing blow')
  assert.equal(c.live.length, 0)
  s.update(1 / 60)
  assert.equal(c.mobs.length, 0, 'mobs empties on the same update as before')
  assert.equal(c.live.length, 0)
  assert.equal(c.bodies.length, 3)
  assert.equal(finished, expected, 'finish() unchanged')
  assert.equal(s.j.done, done, 'j.done unchanged')
  assert.deepEqual(c.bodies.map((b) => b.name), spots.map((p) => p[2]))
  assert(c.bodies.every((b, n) => Math.hypot(b.x - spots[n][0], b.z - spots[n][1]) < 3), 'where they fell (knockback aside)')
  assert(c.bodies.every((b) => !b.boat && b.t0 > 0 - 1e-9))
  advance(s, 24)
  assert.equal(c.bodies.length, 3, 'still lying at 24 s')
  advance(s, 3.2)
  assert.equal(c.bodies.length, 0, 'sunk out after 27 s')
  // a second kill still leaves a body
  s.combat.bury({ x: 0, z: 0, yaw: 0, name: 'Raider', index: 1, boss: false, boat: false, max: 1 }, 0)
  assert.equal(c.bodies.length, 1)
  c.reset()
  assert.equal(c.bodies.length, 0, 'Combat.reset() clears the list')
}

// 2. Cap and leaving: the oldest sinks out at the cap, and a body far from the hero sinks out instead of snapping out
{
  const s = gauntlet(), c = s.combat
  c.mobs.length = 0
  c.bodyCap = 4
  for (let n = 0; n < 6; n++) { s.time += 0.5; c.bury({ x: s.j.x + n, z: s.j.z, yaw: 0, name: 'Raider', index: n, boss: false, boat: false, max: 1 }, 0) }
  assert.equal(c.bodies.filter((b) => s.time - b.t0 < bodyHold(b)).length, 4, 'cap holds four lying bodies')
  advance(s, 2.2)
  assert.equal(c.bodies.length, 4, 'the two oldest finished sinking')
  const keep = c.bodies.length
  s.j.x += 200
  s.update(0.1)
  assert(c.bodies.length === keep, 'not snapped out')
  assert(c.bodies.every((b) => s.time - b.t0 >= bodyHold(b)), 'sinking')
  advance(s, bodySink(c.bodies[0]) + 0.3)
  assert.equal(c.bodies.length, 0)
}

// 3. Boats keep a wreck for a minute; a grapple claim leaves nothing
{
  const s = gauntlet(), c = s.combat
  c.mobs.length = 0
  s.combat.bury({ x: s.j.x + 5, z: s.j.z + 5, yaw: 0, name: 'Patrol', index: 1, boss: false, boat: true, max: 340 }, 0)
  const b = c.bodies[0]
  advance(s, 40)
  assert.equal(c.bodies.length, 1, 'wreck at 40 s')
  advance(s, 30)
  assert.equal(c.bodies.length, 0, 'gone after 63 s')
  const m = { x: 0, z: 0, yaw: 0, name: 'Patrol', index: 2, hp: 5, max: 5, boat: true, boss: false, stun: 0, wind: 0, poise: 0, phase: 1, dead: 0, hurt: 0, claimed: true }
  c.mobs.push(m)
  c.hit(m, 99, 0, 0, true)
  assert.equal(c.bodies.length, 0, 'claimed hull leaves no wreck')
  assert(b.boat)
}

// 4. Fall direction comes from the killing blow
{
  const body = (hitZone, knockDir) => ({ yaw: 0, knockDir, hitZone })
  const near = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.3
  assert(near(fallOf(body('top', Math.PI)), Math.PI), 'cleave: onto the knees and face')
  assert(near(fallOf(body('low', Math.PI)), 0), 'sweep: onto the back')
  assert(near(fallOf(body('thrust', Math.PI)), 0), 'thrust from the front: thrown back')
  assert(near(fallOf(body('thrust', 0)), Math.PI), 'thrust from behind: thrown forward')
  assert(fallOf(body('right', Math.PI)) > 0.8 && fallOf(body('right', Math.PI)) < 2.4, 'right cut: to its right')
  assert(fallOf(body('left', Math.PI)) < -0.8 && fallOf(body('left', Math.PI)) > -2.4, 'left cut: to its left')
}

// 5. The pose lies on the ground, whole size, away from the blow (not 0.62 m under it, not shrunk)
{
  const out = buildSync({ entryPoints: [path.join(__dirname, '../src/game/actor.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['three'], logLevel: 'error' })
  const mod = { exports: {} }
  Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  const { Actor } = mod.exports
  const model = () => {
    const g = new T.Group()
    const mk = (name, x, y) => { const m = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.1), new T.MeshStandardMaterial()); m.name = name; m.position.set(x, y, 0); g.add(m) }
    mk('Torso', 0, 0.943); mk('Chest', 0, 1.15); mk('Head', 0, 1.476)
    for (const [s, x] of [['L', -1], ['R', 1]]) { mk('Arm' + s, 0.212 * x, 1.361); mk('Elbow' + s, 0.23 * x, 1.2); mk('Hand' + s, 0.255 * x, 1.055); mk('Leg' + s, 0.095 * x, 0.883); mk('Foot' + s, 0.095 * x, 0.474) }
    return g
  }
  const at = (a, name) => a.figure.getObjectByName(name).getWorldPosition(new T.Vector3())
  const lie = (fall, dead = 1) => {
    const a = new Actor(model(), new T.Scene(), new T.Texture(), 1)
    let t = 0
    for (let n = 0; n < 60; n++) { a.pose(1 / 60, t, 0, 0, { dead, fall, attack: true, inBattle: true }); t += 1 / 60 }
    a.root.updateMatrixWorld(true)
    return a
  }
  const stand = lie(0, 0)
  assert(at(stand, 'Head').y > 1.3, 'untouched pose still stands')
  for (const fall of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const a = lie(fall), head = at(a, 'Head'), hip = at(a, 'Torso')
    assert(a.figure.scale.x > 0.999, 'no shrink')
    if (process.env.DEBUG_POSE) console.log(fall.toFixed(2), ['Head', 'Torso', 'HandL', 'HandR', 'FootL', 'FootR'].map((n) => n + ' ' + at(a, n).y.toFixed(2)).join(' '))
    for (const n of ['Head', 'Torso', 'HandL', 'HandR', 'FootL', 'FootR']) assert(at(a, n).y > (n.startsWith("Hand") ? -0.12 : -0.01), `${n} above ground at fall ${fall}: ${at(a, n).y.toFixed(3)} (${at(a,'Head').y.toFixed(2)})`)
    assert(head.y < 0.45 && hip.y < 0.4, `lying at fall ${fall}: head ${head.y.toFixed(2)} hip ${hip.y.toFixed(2)}`)
    const toward = (head.x - hip.x) * Math.sin(fall) + (head.z - hip.z) * Math.cos(fall)
    assert(toward > 0.4, `head lands toward the fall direction ${fall}`)
  }
  // a body takes time to fall: still well up a sixth of a second in, down before the first second is out (above)
  const drop = new Actor(model(), new T.Scene(), new T.Texture(), 1); let clock = 0
  for (let n = 0; n < 10; n++) { drop.pose(1 / 60, clock, 0, 0, { dead: Math.min(1, (n + 1) / 27), fall: 0, attack: true, inBattle: true }); clock += 1 / 60 }
  drop.root.updateMatrixWorld(true)
  assert(at(drop, 'Head').y > 0.8, `mid-fall is still upright-ish (${at(drop, 'Head').y.toFixed(2)})`)
}
console.log('Bodies stay 25 s then sink, wrecks stay 60 s, caps and distance sink them, falls follow the blow and lie on the ground.')
