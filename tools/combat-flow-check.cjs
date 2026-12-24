// Combat rules of the 0.31 combat pass, one named case per rule, through the real simulation without WebGL.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { step } = require('../src/game/world.ts')
const { MIRROR } = require('../src/game/zones.ts')
const { FLOW } = require('../src/game/combat-flow.ts')

class TestInput {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1; flick = { x: 0, z: 0 }
  keys = new Set(); press = new Set(); release = new Set()
  holding(k) { return this.keys.has(k) }
  hit(k) { return this.press.delete(k) }
  lifted(k) { return this.release.delete(k) }
  up(k) { this.keys.delete(k); this.release.add(k) }
  thumb() {}
  reset() { this.keys.clear(); this.press.clear(); this.release.clear() }
  clean() { this.press.clear(); this.release.clear() }
}
// The sparring court with its Officer two metres ahead, quiet until a case wakes it
function duel(difficulty = 'Normal') {
  const i = new TestInput(), s = new Simulation(fieldJourney('duel', 'Balanced', difficulty), i, () => {}, 'duel'), c = s.combat
  s.paused = false; s.time = 10; s.j.weapon = 1; s.notice.time = 0
  const foe = c.mobs[0]
  Object.assign(foe, step(s.j, s.facing, 2), { hp: 1000, max: 1000, stun: 0, staggered: 0, wind: 0, guard: null, timer: 99, reactT: 99 })
  c.aimAt = 0; c.safe = 0; c.strikeDelay = 0
  return { s, i, c, j: s.j, foe }
}
const tick = (d, dt = 0.016) => { d.s.time += dt; d.c.update(dt) }
const blow = (d, heavy = false, zone = 'top') => { d.c.strikeDelay = 0; const hp = d.foe.hp; d.c.action(heavy, false, true, zone); return hp - d.foe.hp }
function second(d, metres) {
  const m = d.c.foe('Officer', 1, step(d.j, d.s.facing, metres), 1)
  Object.assign(m, { stun: 99, timer: 99, reactT: 99 }); d.c.mobs.push(m)
  return m
}
const cases = {
  'recovery timings'() {
    const d = duel(); blow(d)
    assert.ok(Math.abs(d.c.strikeDelay - 0.31) < 1e-9, 'light')
    blow(d, true)
    assert.ok(Math.abs(d.c.strikeDelay - 0.56) < 1e-9, 'heavy')
  },
  'a light hit leaves a wind-up, a heavy one cancels it'() {
    const d = duel(); Object.assign(d.foe, { wind: 0.5, windMax: 0.62, heavy: false }); blow(d)
    assert.ok(d.foe.wind > 0, 'light keeps it')
    d.foe.stun = 0; blow(d, true)
    assert.equal(d.foe.wind, 0)
  },
  'a heavy wind-up past the point is braced'() {
    const d = duel(); Object.assign(d.foe, { wind: 0.3, windMax: 1.05, heavy: true }); blow(d)
    assert.equal(d.foe.stun, 0)
  },
  'half poise while staggered'() {
    const gain = (staggered) => { const d = duel(); d.foe.staggered = staggered; d.foe.poise = 0; blow(d, true); return d.foe.poise }
    assert.ok(Math.abs(gain(1) - gain(0) / 2) < 1e-9)
  },
  'a parry ends the foe attack'() {
    const d = duel(); Object.assign(d.foe, { wind: 0.1, heavy: false, zone: 'left', timer: 0 })
    d.c.guard = true; d.c.guardAt = d.s.time; d.c.guardZone = MIRROR.left
    d.c.damage(20, d.foe)
    assert.equal(d.foe.wind, 0)
    assert.ok(d.foe.timer >= 0.45)
  },
  'a tapped guard stays up, then waits to re-arm'() {
    const d = duel(); d.i.press.add('guard'); tick(d)
    assert.equal(d.c.guard, true)
    tick(d, 0.05); assert.equal(d.c.guard, true, 'still up')
    tick(d, 0.1); assert.equal(d.c.guard, false, 'over')
    d.i.press.add('guard'); tick(d, 0.02); assert.equal(d.c.guard, false, 're-arm delay')
    tick(d, FLOW.guardReset); d.i.press.add('guard'); tick(d); assert.equal(d.c.guard, true)
  },
  'an attack ends a tapped guard'() {
    const d = duel(); d.i.press.add('guard'); tick(d)
    d.i.release.add('attack'); tick(d)
    assert.equal(d.c.guard, false)
    assert.ok(d.c.pending, 'the strike is not swallowed')
  },
  'a broken guard pauses'() {
    const d = duel(); d.j.stamina = 1; d.c.guard = true; d.c.guardAt = -5; d.c.guardZone = 'top'; d.foe.zone = 'top'
    d.c.damage(5, d.foe)
    d.j.stamina = 80; d.i.keys.add('guard'); tick(d, 0.2)
    assert.equal(d.c.guard, false)
    tick(d, FLOW.guardBreak); assert.equal(d.c.guard, true)
  },
  'only Story turns a fresh guard to the blow by itself'() {
    const zone = (difficulty) => {
      const d = duel(difficulty); d.c.aim = 'top'; Object.assign(d.foe, { wind: 0.5, windMax: 0.62, zone: 'left', heavy: false })
      d.i.keys.add('guard'); tick(d); return d.c.guardZone
    }
    assert.equal(zone('Story'), MIRROR.left)
    assert.equal(zone('Normal'), 'top')
  },
  'a volley meets the guard pressed on the impact frame'() {
    const lost = (guard) => {
      const d = duel(); d.foe.range = 20; const hp = d.j.hp
      d.c.volleys = [{ delay: 0.001, power: 20, from: d.foe }]
      if (guard) d.i.keys.add('guard')
      tick(d); return hp - d.j.hp
    }
    assert.ok(lost(true) < lost(false) * 0.8)
  },
  'attack and tide charge are separate'() {
    const d = duel(); d.i.keys.add('tidecall'); for (let k = 0; k < 40; k++) tick(d)
    d.i.release.add('attack'); tick(d)
    assert.equal(d.c.pending.heavy, false)
  },
  'dodging a far shot does not tie the counter to the shooter'() {
    const d = duel(); d.c.slip({ ...step(d.j, d.s.facing, 15), hp: 10, boat: false })
    blow(d)
    assert.equal(d.c.counter, 0, 'the near foe took the riposte')
  },
  'focus follows the nearest with 1 m of slack; a picked foe is held'() {
    const d = duel(), a = d.foe; a.stun = 99; const b = second(d, 6); Object.assign(a, step(d.j, d.s.facing, 4)); d.c.lock = true
    tick(d); assert.equal(d.c.focus, a)
    Object.assign(b, step(d.j, d.s.facing, 3.5)); tick(d); assert.equal(d.c.focus, a, 'half a metre is not enough')
    Object.assign(b, step(d.j, d.s.facing, 2.5)); tick(d); assert.equal(d.c.focus, b)
    d.i.press.add('target'); tick(d); assert.equal(d.c.focus, a, 'cycled')
    Object.assign(a, step(d.j, d.s.facing, 9)); tick(d); assert.equal(d.c.focus, a, 'held')
  },
  'the Focus button cycles, then releases after the last foe'() {
    const d = duel(), b = second(d, 6); d.foe.stun = 99; d.c.lock = true; tick(d)
    d.i.press.add('touchFocus'); tick(d); assert.equal(d.c.focus, b)
    d.i.press.add('touchFocus'); tick(d); assert.equal(d.c.lock, false)
  },
  'a short gap between two foes swinging'() {
    const d = duel(), b = second(d, 2); b.stun = 0; Object.assign(d.foe, { wind: 0.01, windMax: 0.62 })
    tick(d, 0.02); b.timer = 0; tick(d, 0.02)
    assert.equal(b.wind, 0, 'waits')
    tick(d, 0.2); assert.ok(b.wind > 0)
  },
  'free cone and lunge limit'() {
    const at = (angle) => { const d = duel(); d.c.lock = false; Object.assign(d.foe, step(d.j, d.s.facing + angle, 2)); return blow(d) }
    assert.ok(at(1.03) > 0)
    assert.equal(at(1.07), 0)
  },
  'a recovering boss is exposed, a casting one keeps its guard'() {
    const hit = (from, guard) => {
      const d = duel(); d.foe.script = () => {}; d.foe.guard = guard; d.c.rng = () => 0.5
      if (from !== null) Object.assign(d.foe, { recoverAt: d.s.time + from, recoverUntil: d.s.time + 2 })
      return blow(d, false, 'top')
    }
    assert.ok(Math.abs(hit(-0.1, null) / hit(null, null) - 1.18) < 1e-6, '18% more')
    assert.equal(hit(-0.1, MIRROR.top), hit(-0.1, null), 'guard down')
    assert.ok(hit(0.5, MIRROR.top) < hit(0.5, null) * 0.5, 'guard up during the cast')
  },
  'a boss move leaves a recovery opening'() {
    const { Director } = require('../src/game/delve/director.ts')
    const d = duel(); d.j.cave = 0
    const boss = new Director(d.s); boss.next = 0; boss.act = 0
    boss.script(d.foe, 1, 0.01)
    assert.ok(d.foe.recoverAt > d.s.time && d.foe.recoverUntil - d.foe.recoverAt >= 1.15)
    assert.ok(boss.next > boss.act, 'the next move waits for the opening to close')
    boss.stagger(d.foe)
    assert.ok(d.foe.staggered >= 2.6 && d.foe.ward === false)
  },
  'out of reach is said only near a foe and never over a notice'() {
    const miss = (metres, notice) => {
      const d = duel(); Object.assign(d.foe, step(d.j, d.s.facing, metres)); if (notice) d.s.brief(notice, 5)
      blow(d); return [d.s.notice.time > 0 ? d.s.notice.title : '', d.s.field.misses]
    }
    assert.deepEqual(miss(4.5), ['Out of reach', 1])
    assert.deepEqual(miss(30), ['', 1])
    assert.deepEqual(miss(4.5, 'Staggered'), ['Staggered', 1])
  },
  'a block reads softer than a hit'() {
    const d = duel(); d.c.guard = true; d.c.guardAt = -5; d.c.guardZone = 'top'; d.foe.zone = 'top'
    d.c.damage(5, d.foe)
    assert.equal(d.c.flash, 0.075)
  },
  'cues: only a guard cue has a side, a mark warns only where it bites'() {
    const d = duel(); Object.assign(d.foe, { wind: 0.4, windMax: 0.6, zone: 'left', heavy: false })
    assert.equal(d.c.incoming.tell.zone, MIRROR.left)
    d.foe.range = 20
    assert.equal(d.c.incoming.tell.kind, 'projectile'); assert.equal(d.c.incoming.tell.zone, undefined)
    d.foe.wind = 0; d.foe.rank = 'champion'
    const mark = (at) => { d.c.hazards = [{ ...at, from: d.foe, left: 1, total: 1, r: 2 }]; return d.c.incoming?.tell.kind }
    assert.equal(mark({ x: d.j.x, z: d.j.z }), 'dodge')
    assert.equal(mark({ x: d.j.x + 9, z: d.j.z }), undefined)
  },
  'old settings get the next-foe key'() {
    const { upgradeSettings, validSettings } = require('../src/game/journey.ts')
    const { defaults } = require('../src/game/catalog.ts')
    const old = (patch) => { const s = structuredClone(defaults); delete s.binds.target; Object.assign(s.binds, patch); upgradeSettings(s); assert.ok(validSettings(s)); return s.binds }
    assert.equal(old({}).target, '\\')
    assert.notEqual(old({ kick: '\\' }).target, '\\')
  },
  'input: typing, lost capture, hold times'() {
    const on = {}, canvasOn = {}
    global.HTMLElement = class { matches() { return true } }
    global.window = { addEventListener: (n, f) => { on[n] = f } }
    global.document = { addEventListener() {}, pointerLockElement: null }
    const { Input } = require('../src/game/input.ts')
    const { defaults } = require('../src/game/catalog.ts')
    const input = new Input({ addEventListener: (n, f) => { canvasOn[n] = f }, setPointerCapture() {} }, () => defaults, () => {})
    input.enabled = () => true
    on.keydown({ key: 'w', code: 'KeyW', target: new global.HTMLElement(), preventDefault() {} })
    assert.equal(input.holding('forward'), false, 'typed in a field')
    assert.equal(typeof canvasOn.lostpointercapture, 'function')
    const held = (pointerType, ms) => {
      input.reset()
      canvasOn.pointerdown({ pointerType, pointerId: 1, button: 0, clientX: 0, clientY: 0, preventDefault() {} })
      input.drag.start -= ms; input.tick(); return input.holding('attack')
    }
    assert.equal(held('mouse', 100), true)
    assert.equal(held('touch', 100), false)
    assert.equal(held('touch', 130), true)
  },
}
let failed = 0
for (const [name, run] of Object.entries(cases)) {
  try { run() } catch (error) { failed++; console.error(`FAIL ${name}: ${error.message.split('\n')[0]}`) }
}
console.log(`combat flow: ${Object.keys(cases).length - failed}/${Object.keys(cases).length} cases pass`)
process.exit(failed ? 1 : 0)
