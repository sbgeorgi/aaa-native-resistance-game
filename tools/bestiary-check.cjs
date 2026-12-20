// 0.18 bestiary rules (SPEC section 6 and 10 row 1, SPEC-AMEND 3, 5, 14, 15, 20, 24) driven through the real Simulation, without WebGL.
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const craft = require('../src/game/items/craft.ts')
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { angle, dist, step } = require('../src/game/world.ts')
const { foeKind } = require('../src/game/combat.ts')
const { enemies } = require('../src/game/catalog.ts')
const { pickZone, brainOf } = require('../src/game/zones.ts')
const { SPECIES, SQUADS } = require('../src/game/bestiary.ts')

// The SPEC section 2 table (with SPEC-AMEND), written out so a changed row in bestiary.ts shows here
const TABLE = {
  Ballestero: [65, 14, 16, 3.2], Espingardero: [60, 16, 20, 5.0], Rodelero: [110, 12, 2.3, 1.75], Montantero: [140, 21, 3.2, 3.0],
  Perrero: [80, 11, 2.3, 1.9], Atambor: [55, 10, 2.1, 2.6], Alano: [55, 11, 2.6, 1.7], 'Feral hog': [95, 15, 6.5, 3.4],
  'Old Tusker': [135, 20, 7.0, 3.0], 'American crocodile': [145, 22, 3.0, 2.9], Jaguar: [130, 20, 5.0, 3.1],
}
const ELITE_NEW = ['Montantero', 'Old Tusker', 'American crocodile', 'Jaguar']
const CREATURES = ['Alano', 'Feral hog', 'Old Tusker', 'American crocodile', 'Jaguar']

// Seeded rng (mulberry32) so a run is the same every time
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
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
// A fight of `name` (a foe or a squad) at AL `al`, the hero untouchable-free (safe 0), no slow, seeded rolls
function fight(name, n = 1, al = 1) {
  const i = new TestInput(), s = new Simulation(fieldJourney('duel', 'Balanced'), i, () => {}, 'duel')
  s.paused = false
  s.j.weapon = 1
  const c = s.combat
  c.mobs = []
  c.start(name, n, s.j, 'optional', '', al)
  c.rng = seeded(18)
  c.safe = 0; c.slow = 0; c.dodge = 0
  return { s, c, j: s.j, m: c.mobs[0] }
}
// Put a mob `d` metres ahead of the hero (or at `side` rad off the facing), facing the hero, idle, with a long timer
function place(s, m, d, side = 0) {
  Object.assign(m, step(s.j, s.facing + side, d))
  m.yaw = angle(m, s.j); m.stun = 0; m.staggered = 0; m.wind = 0; m.timer = 30; m.reactT = 30; m.dash = undefined
}
// Release a wind-up next frame: the creature starts its dash
function release(s, m) {
  m.wind = 0.001; m.windMax = 0.5; m.feinted = true; m.intent = angle(m, s.j)
}
const run = (c, seconds, dt = 1 / 60, each = () => {}) => { for (let t = 0; t < seconds - 1e-9; t += dt) { c.update(dt); each() } }

const failed = [], passed = []
function check(name, fn) {
  try { fn(); passed.push(name) } catch (e) { failed.push(`${name}: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`) }
}

// 1. Every species is a catalog foe with the table's stats, live at AL 1; kind and the elite list
check('catalog rows and AL 1 stats', () => {
  assert.deepEqual(Object.keys(SPECIES).sort(), Object.keys(TABLE).sort(), 'SPECIES names are the table names')
  for (const [name, stats] of Object.entries(TABLE)) {
    assert.deepEqual(enemies[name], stats, `catalog.enemies ${name}`)
    const { m } = fight(name, 1, 1)
    assert.deepEqual([m.name, m.max, m.power, m.range, m.interval], [name, ...stats], `${name} at AL 1`)
  }
})
check('foeKind: the four new elites are elite, the rest foot', () => {
  for (const name of Object.keys(TABLE)) assert.equal(foeKind(name, false), ELITE_NEW.includes(name) ? 'elite' : 'foot', name)
})
check('combat ELITES equal progression-check ELITE', () => {
  const src = fs.readFileSync(path.join(__dirname, 'progression-check.cjs'), 'utf8')
  const set = src.match(/const ELITE = new Set\(\[([^\]]*)\]\)/)
  assert.ok(set, 'ELITE set found in progression-check.cjs')
  const listed = [...set[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort()
  assert.deepEqual(Object.keys(enemies).filter((n) => foeKind(n, false) === 'elite').sort(), listed)
})
check('zones and brains fall back to the species rows; 0.17 rows unchanged', () => {
  const grid = Array.from({ length: 200 }, (_, k) => k / 200)
  assert.ok(!grid.map((r) => pickZone('Alano', r)).includes('top'), 'an alano never cuts high')
  assert.ok(!grid.map((r) => pickZone('American crocodile', r)).includes('thrust'), 'a crocodile never thrusts')
  assert.equal(pickZone('Jaguar', 0.1), 'top', 'the jaguar comes over the top')
  assert.equal(pickZone('Raider', 0.95), 'low'); assert.equal(pickZone('Raider', 0.1), 'top')
  assert.equal(pickZone('Halberdier', 0.9), 'thrust')
  assert.deepEqual(brainOf('Rodelero', false, false), { react: 0.2, guard: 0.8, feint: 0.15 }, 'rodelero brain')
  assert.deepEqual(brainOf('Jaguar', false, false), { react: 0.3, guard: 0, feint: 0.18 }, 'jaguar brain')
  assert.deepEqual(brainOf('Officer', false, false), { react: 0.2, guard: 0.7, feint: 0.32 })
  assert.deepEqual(brainOf('Raider', false, false), { react: 0.4, guard: 0.3, feint: 0.1 })
})

// 2. Creatures guard nothing and never shoot (the hog's 6.5 m reach is a charge, not a volley)
check('creatures guard null', () => {
  for (const name of CREATURES) {
    const { s, c, m } = fight(name)
    place(s, m, 2.5); m.reactT = 0; m.lurk = 0
    c.rng = () => 0
    c.update(1 / 60)
    assert.equal(m.guard, null, name)
  }
})
check('creatures are not ranged: the release is a dash, never a volley', () => {
  for (const name of CREATURES) {
    const { s, c, m } = fight(name)
    place(s, m, 5); m.lurk = 0; release(s, m)
    c.update(1 / 60)
    assert.equal(c.volleys.length, 0, `${name} shot a volley`)
    assert.ok(m.dash, `${name} dashes`)
  }
})

// 3. The dash: damage only at its end, through damage(); dodge, stun and cover
function hogDash() {
  const r = fight('Feral hog')
  r.m.hp = r.m.max = 1000
  place(r.s, r.m, 5); release(r.s, r.m)
  r.j.hp = r.hp0 = 100
  r.c.update(1 / 60)
  return r
}
check('dash: no damage before it ends, damage at the end, speed and yaw follow it', () => {
  const { c, j, m, s } = hogDash()
  assert.ok(m.dash, 'the wind-up became a dash')
  assert.equal(j.hp, 100, 'no damage when the wind-up ends')
  let frames = 0
  while (m.dash && frames < 120) {
    assert.equal(j.hp, 100, 'no damage during the dash')
    c.update(1 / 60); frames++
    if (m.dash) {
      assert.ok(m.speed > 0, 'speed > 0 during a dash')
      assert.ok(Math.abs(m.yaw - m.dash.dir) < 1e-9, 'yaw is the dash direction')
    }
  }
  assert.ok(!m.dash && frames > 3, `the dash ran several frames and ended (${frames})`)
  assert.ok(j.hp < 100, 'the hog hits at the end of its dash')
  assert.ok(dist(m, s.j) < 1.9, 'it ended on the hero')
})
check('dash: a dodge at the end avoids it (slip)', () => {
  const { c, j, m, s } = hogDash()
  const dodges = s.field.dodges
  c.dodge = 5
  run(c, 1)
  assert.equal(j.hp, 100, 'dodged charge does no damage')
  assert.equal(s.field.dodges, dodges + 1, 'the dodge is a Tide Slip')
  assert.ok(!m.dash)
})
check('dash: a stun cancels it, no damage', () => {
  const { c, j, m } = hogDash()
  c.update(1 / 60)
  c.hit(m, 1, 0, 0)
  run(c, 1)
  assert.equal(m.dash, undefined, 'the stunned hog lost its dash')
  assert.equal(j.hp, 100, 'no damage from a cancelled dash')
})
check('dash: a hog that misses skids (stun 0.95)', () => {
  const { c, j, m, s } = hogDash()
  Object.assign(s.j, step(s.j, angle(m, s.j) + Math.PI / 2, 5)) // the hero steps aside; track 0.2 keeps the line
  let stunAtEnd = -1
  for (let k = 0; k < 120 && stunAtEnd < 0; k++) { c.update(1 / 60); if (!m.dash) stunAtEnd = m.stun }
  assert.equal(j.hp, 100, 'the charge missed')
  assert.ok(Math.abs(stunAtEnd - 0.95) < 1e-9, `skid stun 0.95, got ${stunAtEnd}`)
})
check('dash: cover stops it and is not passed', () => {
  const r = fight('Feral hog')
  const { s, c, j, m } = r
  m.hp = m.max = 1000
  place(s, m, 5)
  const tree = { ...step(s.j, s.facing, 2.5), r: 0.5, h: 99, k: 'palm', id: 'bestiary-palm' }
  s.barriers.push(tree)
  release(s, m)
  j.hp = 100
  const treeAt = dist(s.j, tree)
  let minAlong = Infinity // the hog's nearest approach to the hero
  run(c, 1, 1 / 60, () => { minAlong = Math.min(minAlong, dist(m, s.j)) })
  assert.equal(j.hp, 100, 'no damage through cover')
  assert.ok(minAlong > treeAt, `the hog stayed behind the tree (${minAlong.toFixed(2)} > ${treeAt.toFixed(2)})`)
})

// 4. Heavy rhythm: Old Tusker every 2nd charge, Montantero every 3rd swing
function swings(name, d, count) {
  const { s, c, m } = fight(name)
  m.hp = m.max = 1000
  const out = []
  for (let k = 0; k < count; k++) {
    place(s, m, d); m.timer = 0; m.lurk = 0
    c.update(1 / 60)
    out.push([m.heavy, m.windMax])
  }
  return out
}
check('Old Tusker: every 2nd charge heavy, wind 1.05 heavy and 0.95 else', () => {
  assert.deepEqual(swings('Old Tusker', 3, 4), [[false, 0.95], [true, 1.05], [false, 0.95], [true, 1.05]])
})
check('Feral hog never heavy; Alano wind 0.45', () => {
  assert.deepEqual(swings('Feral hog', 3, 3), [[false, 0.9], [false, 0.9], [false, 0.9]])
  assert.deepEqual(swings('Alano', 2, 2), [[false, 0.45], [false, 0.45]])
})
check('Montantero: every 3rd swing heavy (SPEC-AMEND 15)', () => {
  assert.deepEqual(swings('Montantero', 2.5, 3), [[false, 0.7], [false, 0.7], [true, 1.05]])
})

// 5. The crocodile lurks until 6 m, a hit, or 6 s
const croc = (d) => { const r = fight('American crocodile'); place(r.s, r.m, d); r.m.timer = 0.5; return r }
check('crocodile lurks still at 10 m', () => {
  const { c, m } = croc(10)
  assert.ok(m.lurk > 0, 'a crocodile starts lurking')
  const at = { x: m.x, z: m.z }
  run(c, 3)
  assert.deepEqual([m.x, m.z, m.timer], [at.x, at.z, 0.5], 'no step, no timer while lurking')
  assert.ok(m.lurk > 0)
})
check('crocodile wakes at 6 m', () => {
  const { c, m, s } = croc(10)
  run(c, 1)
  place(s, m, 5.5); m.timer = 0.5
  c.update(1 / 60)
  assert.equal(m.lurk, 0)
})
check('crocodile wakes on a hit', () => {
  const { c, m } = croc(10)
  m.hp = m.max = 1000
  run(c, 0.5)
  c.hit(m, 1, 0, 0)
  run(c, 0.5)
  assert.equal(m.lurk, 0)
})
check('crocodile wakes after 6 s', () => {
  const { c, m } = croc(10)
  run(c, 5.5)
  assert.ok(m.lurk > 0, 'still lurking at 5.5 s')
  run(c, 0.6)
  assert.ok(!(m.lurk > 0), 'awake after 6 s')
})
check('no other foe lurks', () => {
  for (const name of Object.keys(TABLE)) if (name !== 'American crocodile') assert.equal(fight(name).m.lurk, 0, name)
})

// 6. Auras: only the attack timer runs faster, never the wind-up
function tick(c, m, dt = 0.1) { m.timer = 10; const t = m.timer; c.update(dt); return (t - m.timer) / dt }
check('Perrero: his alanos x1.25 while he lives, x1 after', () => {
  const { s, c } = fight('Dog pack', 3)
  const [perrero, a1, a2] = c.mobs
  place(s, perrero, 12, 0.6); place(s, a1, 8); place(s, a2, 8, -0.6)
  a1.timer = 10
  assert.ok(Math.abs(tick(c, a1) - 1.25) < 1e-9, 'alano timer x1.25')
  assert.ok(Math.abs(tick(c, perrero) - 1) < 1e-9, 'the handler himself x1')
  perrero.hp = 0
  assert.ok(Math.abs(tick(c, a1) - 1) < 1e-9, 'x1 after his death')
})
check('Atambor: every ally x1.12 inside 20 m, x1 outside; wind-up unchanged', () => {
  const { s, c } = fight('Escuadra', 4)
  const [rod, bal, esp, drum] = c.mobs
  place(s, rod, 8); place(s, bal, 12, 0.5); place(s, esp, 14, -0.5); place(s, drum, 12, 1)
  assert.ok(dist(drum, rod) < 20)
  assert.ok(Math.abs(tick(c, rod) - 1.12) < 1e-9, 'rodelero x1.12 near the drum')
  assert.ok(Math.abs(tick(c, drum) - 1) < 1e-9, 'not on himself')
  rod.wind = 0.5; rod.windMax = 0.52; rod.feinted = true
  c.update(0.1)
  assert.ok(Math.abs(rod.wind - 0.4) < 1e-9, `wind-up keeps plain rate (${rod.wind})`)
  place(s, drum, 30, Math.PI)
  rod.wind = 0
  assert.ok(dist(drum, rod) > 20)
  assert.ok(Math.abs(tick(c, rod) - 1) < 1e-9, 'x1 outside 20 m')
})

// 7. Squads spawn their names through start() with no new parameter
check('each squad spawns its names', () => {
  for (const [squad, names] of Object.entries(SQUADS)) {
    const { c } = fight(squad, names.length)
    assert.deepEqual(c.mobs.map((m) => m.name), [...names], squad)
  }
  assert.deepEqual(fight('Officer', 3).c.mobs.map((m) => m.name), ['Officer', 'Marksman', 'Raider'], 'the Officer rule holds')
})

// 8. The alano circles inside its range while its timer runs; the espingarda smokes grey
check('alano circles at 0.4 speed', () => {
  const { s, c, m } = fight('Alano')
  place(s, m, 2); m.timer = 1
  const d0 = dist(m, s.j)
  c.update(1 / 30)
  assert.ok(Math.abs(m.speed - 0.4 * 6.2) < 1e-9, `circle speed ${m.speed}`)
  assert.ok(Math.abs(dist(m, s.j) - d0) < 0.1, 'a strafe, not an approach')
})
check('espingarda shot: grey smoke burst, a volley; the crossbow has none', () => {
  for (const [name, smoke] of [['Espingardero', true], ['Ballestero', false]]) {
    const { s, c, m } = fight(name)
    const pulses = []
    const orig = s.pulse.bind(s)
    s.pulse = (kind, radius, p, color, ...rest) => { pulses.push([kind, color]); return orig(kind, radius, p, color, ...rest) }
    place(s, m, 10); release(s, m)
    c.update(1 / 60)
    assert.equal(c.volleys.length, 1, `${name} volley`)
    assert.equal(pulses.some(([k, col]) => k === 'burst' && col === 0xb9b2a6), smoke, `${name} smoke`)
    assert.ok(!pulses.some(([k, col]) => k === 'burst' && col !== 0xb9b2a6), `${name} no fire burst`)
  }
})

// 9. Kills: one recordKill each, ilvl = AL (+2 elite) on a dropped item, 0.17 leaf or wood; the Raider unchanged
function kill(name, al) {
  const r = fight(name, 1, al)
  const { s, c, j, m } = r
  const calls = []
  const orig = craft.recordKill
  craft.recordKill = (jj, kind, item) => { calls.push([kind, item]); return orig(jj, kind, item) }
  try {
    c.rng = () => 0; c.safe = 0
    place(s, m, 2); m.hp = 1
    const leaf = j.inventory.leaf || 0, wood = j.inventory.wood || 0
    c.hit(m, 10, 1, 0)
    return { s, calls, mat: (j.inventory.leaf || 0) - leaf + (j.inventory.wood || 0) - wood, hide: j.inventory.hide || 0 }
  } finally { craft.recordKill = orig }
}
for (const [name, kind] of [['Raider', 'foot'], ['Alano', 'foot'], ['Feral hog', 'foot'], ['Old Tusker', 'elite'], ['American crocodile', 'elite'], ['Montantero', 'elite']]) {
  check(`${name} kill: one recordKill (${kind}), ilvl, leaf or wood`, () => {
    const { s, calls, mat, hide } = kill(name, 20)
    assert.equal(calls.length, 1, 'one recordKill per kill')
    assert.equal(calls[0][0], kind)
    if (calls[0][1]) assert.equal(calls[0][1].ilvl, 20 + (kind === 'elite' ? 2 : 0), 'ilvl = AL (+2 elite)')
    assert.equal(s.groundItems.length, calls[0][1] ? 1 : 0, 'the item lies on the ground')
    assert.equal(mat, 1, 'one leaf or wood')
    assert.equal(hide, 0, 'no hide item (SPEC-AMEND 5)')
  })
}

for (const p of passed) console.log('ok   ' + p)
for (const f of failed) console.log('FAIL ' + f)
if (failed.length) {
  console.log(`bestiary-check: ${failed.length} failed, ${passed.length} passed`)
  process.exit(1)
}
console.log(`bestiary-check passed: ${passed.length} checks (stats, kinds, zones, guard, dash, skid, cover, heavies, lurk, auras, squads, circle, smoke, kills).`)
