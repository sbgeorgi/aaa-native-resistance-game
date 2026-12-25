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
  s.field.done = true // or the emptied trial ends and pauses the run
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
  const g = start(); sprint(g); g.i.down('crouch'); run(g, 8); const was = g.s.speed; g.i.press.add('jump'); let low = was; run(g, 12, () => (low = Math.min(low, g.s.speed))); assert.ok(low > was - 0.5, `crouch still held at take-off: ${was} -> ${low}`)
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
{ // a long fall hurts whatever is pressed on the way down; only the break-fall softens it, and that press costs nothing
  const fall = (mode) => {
    const g = start(), { s, i } = g; s.y = 33; s.air = 0.3; const hp = s.j.hp
    let done = false, spent = 0
    if (mode === 'strike') { run(g, 6); i.release.add('attack'); run(g, 1) }
    if (mode === 'dodge') { run(g, 4); i.down('dodge'); run(g, 1); i.up('dodge') }
    run(g, 300, () => { if (mode === 'roll' && !done && s.y - 3 < 1.4) { done = true; const had = s.j.stamina; i.down('dodge'); s.update(H); i.clean(); spent = had - s.j.stamina; i.up('dodge') } })
    return { lost: hp - s.j.hp, seen: g.seen, spent }
  }
  const none = fall('none'), strike = fall('strike'), dodge = fall('dodge'), roll = fall('roll')
  for (const [name, f] of Object.entries({ none, strike, dodge })) assert.ok(f.lost > 10, `30 m with ${name}: ${f.lost} hp`)
  assert.ok(roll.lost < none.lost && roll.seen.has('roll') && !roll.seen.has('dash') && roll.spent <= 0, `break-fall ${roll.lost} of ${none.lost}, spent ${roll.spent}`)
}
{ // two posts are not a ladder, and a fall has one air dash in it
  const g = start(), { s, i } = g, j = s.j, a = step(j, s.facing, 1), b = step(j, s.facing, -1)
  s.barriers = [{ ...a, r: 0.4, h: 99 }, { ...b, r: 0.4, h: 99 }]
  i.down('jump'); run(g, 1); i.up('jump')
  let kicks = 0, n = 0, peak = 0, was = -1
  run(g, 420, (f) => { if (f % 10 === 9) i.press.add('jump'); peak = Math.max(peak, s.y - 3); if (s.air === 0) n = 0; if (s.act?.id === 'kick' && s.act.t0 !== was) { was = s.act.t0; kicks = Math.max(kicks, ++n) } })
  assert.ok(kicks <= 2 && peak < 4, `${kicks} kicks in one airtime, ${peak} m`)
  const h = start(); h.s.y = 20; h.s.air = 0.3; h.i.down('dodge'); run(h, 1); h.i.up('dodge'); assert.equal(h.s.act?.id, 'dash'); run(h, 30)
  const stamina = h.s.j.stamina; h.i.down('dodge'); run(h, 1); assert.ok(h.s.act?.id !== 'dash' && h.s.j.stamina >= stamina && h.s.combat.dodge <= 0, 'one air dash')
}
{ // the plunge needs height and breath
  const jump = (frames, stamina) => { const g = start(), { s, i } = g; s.j.stamina = stamina; i.press.add('jump'); run(g, frames); const had = s.j.stamina; i.release.add('attack'); run(g, 1); return { act: s.act?.id, cost: had - s.j.stamina } }
  assert.equal(jump(17, 100).act, 'plunge'); assert.ok(Math.abs(jump(17, 100).cost - 14) < 1.5, `plunge costs ${jump(17, 100).cost}`)
  assert.notEqual(jump(17, 0).act, 'plunge'); assert.notEqual(jump(4, 100).act, 'plunge')
  const g = start(); g.s.j.flags.push('echoes_heard'); g.i.down('jump'); run(g, 18); g.i.release.add('attack'); run(g, 4); assert.equal(g.s.act?.id, 'plunge', 'a held jump must not glide out of the plunge')
}
{ // a press just before landing, or just after the ledge, still jumps; a tap hops lower than a held press
  const g = start(); g.s.y = 3.35; g.s.air = 0.3; g.s.vy = -4; g.i.press.add('jump'); let up = 0; run(g, 20, () => (up = Math.max(up, g.s.vy))); assert.ok(up > 5, `buffered ${up}`)
  const ledge = (frames) => { const c = start(); let h = 3; c.s.floor = () => h; run(c, 5); h = 0.5; run(c, frames); c.i.press.add('jump'); run(c, 1); return c.s.vy }
  assert.ok(ledge(5) > 5.9, `coyote ${ledge(5)}`); assert.ok(ledge(12) < 0, 'too late')
  const apex = (tap) => { const c = start(); c.i.down('jump'); let top = 0; run(c, 1); if (tap) c.i.up('jump'); run(c, 80, () => (top = Math.max(top, c.s.y - 3))); return top }
  assert.ok(apex(true) < 0.8 && apex(false) > 1.15 && apex(false) < 1.35, `tap ${apex(true)}, held ${apex(false)}`)
}
{ // toggle mode: two taps at a sprint are two slides, and nobody is left crouched
  const g = start(), { s, i } = g; s.j.settings.toggle = true
  const tap = () => { if (i.holding('crouch')) i.up('crouch'); else i.down('crouch') }
  for (const n of [1, 2]) { s.j.stamina = 100; sprint(g); tap(); run(g, 1); assert.equal(s.act?.id, 'slide', `slide ${n}`); run(g, 150); assert.ok(!s.crouch, 'left crouched') }
}
{ // a slide costs breath; an elite only stumbles, a wall protects, and one slide hits a body once
  const slide = (rank, walled) => {
    const g = start(), { s, i, foe } = g; sprint(g); s.j.stamina = 50
    Object.assign(foe, step(s.j, s.facing, 2.5), { rank, hp: 9999, max: 9999, stun: 0, staggered: 0 })
    s.combat.mobs = [foe]; Object.defineProperty(s, 'inBattle', { value: true, configurable: true })
    if (walled) s.combat.barred = () => true
    let hits = 0; const smite = s.combat.smite.bind(s.combat); s.combat.smite = (...a) => (hits++, smite(...a))
    s.combat.update = () => {}
    const had = s.j.stamina; i.down('crouch'); run(g, 1); const cost = had - s.j.stamina
    let stun = 0, stagger = 0; run(g, 40, () => { stun = Math.max(stun, foe.stun); stagger = Math.max(stagger, foe.staggered) })
    return { hits, stun, stagger, cost }
  }
  const plain = slide(undefined), elite = slide('champion'), hidden = slide(undefined, true)
  assert.ok(Math.abs(plain.cost - 8) < 1 && plain.hits === 1 && plain.stun > 1, JSON.stringify(plain))
  assert.ok(elite.hits === 1 && elite.stun > 0 && elite.stun <= 0.6 && !elite.stagger, JSON.stringify(elite))
  assert.equal(hidden.hits, 0)
  const g = start(); sprint(g); g.s.j.stamina = 2; g.i.down('crouch'); run(g, 1); assert.notEqual(g.s.act?.id, 'slide', 'no breath, no slide')
}
{ // head-on into a wall at a sprint staggers; a glancing touch does not
  const hit = (off) => { const g = start(), { s } = g; sprint(g); const w = wall(g, 3, 3, 1); if (off) Object.assign(w, step(w, s.j.yaw + Math.PI / 2, off)); g.i.keys.delete('sprint'); g.i.keys.add('sprint'); run(g, 40); return g.seen.has('stagger') }
  assert.ok(hit(0), 'head on'); assert.ok(!hit(1.25), 'glancing')
}
{ // a swing or a guard is never hidden by a running leap; a tap still clears a ground hazard
  const g = start(); sprint(g); g.i.down('jump'); run(g, 9); assert.equal(g.s.act?.id, 'leap'); g.s.combat.strike = 1; run(g, 1); assert.notEqual(g.s.act?.id, 'leap', 'the swing is seen')
  const t = start(); t.i.down('jump'); run(t, 1); t.i.up('jump'); let air = 0; run(t, 80, () => (air = Math.max(air, t.s.air))); assert.ok(air > 0.55, `a tap is ${air} s of air; hazards are cleared past 0.35`)
  const q = start(); q.i.down('jump'); q.i.up('jump'); let top = 0; run(q, 80, () => (top = Math.max(top, q.s.y - 3))); assert.ok(top < 0.9, `pressed and let go in one step hops ${top}`)
}
{ // toggle: a second tap ends the slide and leaves her standing
  const g = start(); g.s.j.settings.toggle = true; sprint(g); g.i.down('crouch'); run(g, 6); assert.equal(g.s.act?.id, 'slide'); g.i.down('crouch'); run(g, 2); assert.ok(g.s.act?.id !== 'slide' && !g.s.crouch, 'still sliding')
}
{ // no dodge in a vault, no plunge out of a guard, no rescue dash out of a long fall
  const v = start(); sprint(v); wall(v, 4, 1); for (let f = 0; f < 60 && v.s.act?.id !== 'vault'; f++) run(v, 1); v.i.down('dodge'); run(v, 1); assert.equal(v.s.act?.id, 'vault')
  const p = start(); p.s.y = 8; p.s.air = 0.4; p.s.combat.guard = true; assert.equal(p.s.plunge(), false, 'guard holds')
  const d = start(); d.s.y = 30; d.s.air = 0.6; d.s.vy = -12; d.i.down('dodge'); run(d, 1); assert.ok(d.s.vy < -12, `dash lifted her to ${d.s.vy}`)
}
for (const id of ['roll', 'side', 'back', 'spring', 'vault', 'slide', 'kick', 'smash', 'skid', 'flip', 'dash', 'plunge', 'leap', 'cartwheel', 'stagger']) assert.ok(CLIPS[id], `${id} has a pose`)
{ // a new place starts at rest
  const g = start(); sprint(g); g.i.z = 0; g.s.warp({ x: g.s.j.x, z: g.s.j.z }, 0); assert.ok(!g.s.vx && !g.s.vz && !g.s.act)
}
console.log('Moves: weight, walls, slide, long jump, vault, wall kick, somersault, dash, plunge, break-fall, jump timing, limits, stagger, dodge shapes, flow.')
