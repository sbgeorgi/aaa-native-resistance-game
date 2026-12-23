// The hero's moves on the ground and in the air, driven through the real simulation with key presses
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const Module = require('node:module'), path = require('node:path'), resolve = Module._resolveFilename
Module._resolveFilename = function (id, ...rest) { return resolve.call(this, id.startsWith('@/') ? path.join(__dirname, '../src', id.slice(2)) : id, ...rest) }
const { fieldJourney } = require('../src/game/field.ts'), { Simulation } = require('../src/game/simulation.ts'), { step, dist, angle } = require('../src/game/world.ts')
const { CLIPS } = require('../src/game/moves.ts')
class Keys {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1; keys = new Set(); press = new Set(); release = new Set()
  holding(k) { return this.keys.has(k) } hit(k) { return this.press.delete(k) } lifted(k) { return this.release.delete(k) }
  up(k) { this.keys.delete(k); this.release.add(k) } reset() { this.clean(); this.keys.clear() } clean() { this.press.clear(); this.release.clear() }
  down(k) { this.keys.add(k); this.press.add(k) }
}
const H = 1 / 60
function start(mode = 'duel', flat = true) {
  const i = new Keys(), s = new Simulation(fieldJourney(mode, 'Balanced'), i, () => {}, mode)
  s.paused = false
  s.barriers = []
  if (flat) s.floor = () => 3
  s.y = s.floor(s.j)
  const foe = s.combat.mobs[0]
  s.combat.mobs = [] // nobody to focus on: a locked camera turns the run
  return { s, i, foe, seen: new Set() }
}
const run = (g, n, each) => { for (let f = 0; f < n; f++) { g.s.update(H); g.i.clean(); if (g.s.act) g.seen.add(g.s.act.id); each?.(f) } }
const sprint = (g, n = 60) => { g.i.keys.add('sprint'); g.i.z = 1; run(g, n) }
const wall = (g, ahead, h, r = 0.5) => { const w = { ...step(g.s.j, g.s.facing, ahead), r, h: g.s.y + h }; g.s.barriers = [w]; return w }

{ // weight: not at full speed at once, and a sprint does not stop on a coin
  const g = start(), { s, i } = g
  i.keys.add('sprint'); i.z = 1; run(g, 5)
  assert.ok(s.speed > 2 && s.speed < 6, `five frames in: ${s.speed}`)
  run(g, 55); assert.ok(s.speed > 8.4, `top speed ${s.speed}`)
  const at = { x: s.j.x, z: s.j.z }
  i.z = 0; run(g, 40)
  const far = dist(at, s.j)
  assert.ok(g.seen.has('skid') && s.speed < 0.1 && far > 0.7 && far < 2.2, `brakes over ${far} m`)
}
{ // a wall stops you, and you do not run on the spot against it
  const g = start(); sprint(g); wall(g, 3, 3, 1); g.i.keys.delete('sprint'); run(g, 60)
  assert.ok(g.s.speed < 0.6, `speed into a wall ${g.s.speed}`)
}
{ // slide: keeps the sprint, slows by friction, ends by itself; downhill it runs on
  const go = (slope) => {
    const g = start(), { s, i } = g, o = { x: s.j.x, z: s.j.z }, a = s.j.yaw
    s.floor = (p) => 30 - slope * ((p.x - o.x) * Math.sin(a) - (p.z - o.z) * Math.cos(a)); s.y = 30
    sprint(g); const at = { x: s.j.x, z: s.j.z }
    i.down('crouch'); run(g, 1); assert.equal(s.act?.id, 'slide')
    let f = 0; while (s.act?.id === 'slide' && f++ < 300) run(g, 1)
    return dist(at, s.j)
  }
  const flat = go(0), down = go(0.35)
  assert.ok(flat > 4 && flat < 11, `slides ${flat} m on the flat`)
  assert.ok(down > flat + 2, `and ${down} m downhill`)
}
{ // a slide into a jump goes further than a running jump
  const go = (slide) => { const g = start(), { s, i } = g; sprint(g); if (slide) { i.down('crouch'); run(g, 8) } const at = { x: s.j.x, z: s.j.z }; i.press.add('jump'); run(g, 3); let f = 0; while (s.air > 0 && f++ < 120) run(g, 1); return dist(at, s.j) }
  assert.ok(go(true) > go(false) * 1.05, `long jump ${go(true)} against ${go(false)}`)
}
{ // vault: over a low wall at a sprint and down behind it, never through a tall one or onto another
  const g = start(), { s } = g; sprint(g); const w = wall(g, 4, 1)
  let top = 0; run(g, 60, () => (top = Math.max(top, s.y - 3)))
  assert.ok(g.seen.has('vault') && Math.abs(angle(w, s.j) - s.facing) < 0.4 && top > 0.5 && s.y === 3, `cleared it, ${top} m up`)
  const tall = start(); sprint(tall); wall(tall, 4, 2.4); run(tall, 60); assert.ok(!tall.seen.has('vault'))
  const two = start(); sprint(two); const a = wall(two, 4, 1); two.s.barriers.push({ ...step(a, two.s.facing, 1.6), r: 0.6, h: 9 }); run(two, 60); assert.ok(!two.seen.has('vault'))
}
{ // wall kick: once a wall, sent away from it
  const g = start(), { s, i } = g; sprint(g); const w = wall(g, 3.2, 6, 0.8)
  i.press.add('jump'); run(g, 16); i.press.add('jump'); i.z = 0; run(g, 1)
  assert.equal(s.act?.id, 'kick'); assert.ok(s.vy > 6)
  const d = dist(w, s.j); run(g, 10); assert.ok(dist(w, s.j) > d + 0.6)
}
{ // somersault: one a jump, only from a run; dash in the air; blade down
  const g = start(), { s, i } = g; sprint(g)
  i.press.add('jump'); run(g, 20); i.press.add('jump'); run(g, 1); assert.equal(s.act?.id, 'flip')
  const v = s.vy; run(g, 8); i.press.add('jump'); run(g, 1); assert.ok(s.vy < v, 'no second one')
  i.press.add('dodge'); run(g, 1); assert.equal(s.act?.id, 'dash')
  const p = start(), { foe } = p, hp = foe.hp
  p.i.press.add('jump'); run(p, 20)
  p.s.combat.mobs = [Object.assign(foe, step(p.s.j, p.s.facing, 1.8))]; p.i.release.add('attack'); run(p, 1); assert.equal(p.s.act?.id, 'plunge')
  run(p, 20); assert.ok(p.s.air === 0 && foe.hp < hp, 'the plunge lands and hurts')
}
{ // falls: a roll takes more than half the hurt; a dodge has a shape for each side
  const drop = (tuck) => { const g = start(), { s, i } = g; s.y = 16; s.air = 1; if (tuck) i.keys.add('crouch'); const hp = s.j.hp; run(g, 110); return { lost: hp - s.j.hp, seen: g.seen } }
  const hard = drop(false), soft = drop(true)
  assert.ok(hard.lost > 0 && soft.lost < hard.lost * 0.6 && soft.seen.has('roll') && hard.seen.has('smash'), `${hard.lost} against ${soft.lost}`)
  const way = (x, z) => { const g = start(); g.s.combat.guard = true; Object.assign(g.i, { x, z }); g.s.facing = g.s.j.yaw; g.i.press.add('dodge'); g.s.move(H); return g.s.act }
  assert.deepEqual([way(0, 1).id, way(1, 0).id, way(-1, 0).side, way(0, -1).id], ['roll', 'side', -1, 'back'])
}
{ // flow: a chain of different moves gives back breath, the same one over and over does not
  const { s } = start(); s.j.stamina = 20
  s.link('Slide'); s.link('Vault'); assert.ok(s.flow.n === 2 && s.j.stamina > 20)
  const at = s.j.stamina; s.link('Vault'); s.link('Vault'); assert.ok(s.flow.n === 2 && s.j.stamina === at)
  s.time += 3; s.link('Roll'); assert.equal(s.flow.n, 1)
}
for (const id of ['roll', 'side', 'back', 'spring', 'vault', 'slide', 'kick', 'smash', 'skid', 'flip', 'dash', 'plunge']) assert.ok(CLIPS[id], `${id} has a pose`)
{ // a new place starts at rest
  const g = start(); sprint(g); g.i.z = 0; g.s.warp({ x: g.s.j.x, z: g.s.j.z }, 0); assert.ok(!g.s.vx && !g.s.vz && !g.s.act)
}
console.log('Moves: weight, walls, slide, long jump, vault, wall kick, somersault, dash, plunge, break-fall, dodge shapes, flow.')
