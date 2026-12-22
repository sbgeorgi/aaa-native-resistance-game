// 0.18 bestiary rules (SPEC section 6 and 10 row 1, SPEC-AMEND 3, 5, 14, 15, 20, 24) driven through the real Simulation, without WebGL.
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const craft = require('../src/game/items/craft.ts')
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { angle, delta, dist, step } = require('../src/game/world.ts')
const { foeKind } = require('../src/game/combat.ts')
const { enemies } = require('../src/game/catalog.ts')
const { pickZone, brainOf } = require('../src/game/zones.ts')
const { SPECIES, SQUADS } = require('../src/game/bestiary.ts')

// The SPEC section 2 table (with SPEC-AMEND), written out so a changed row in bestiary.ts shows here
const TABLE = {
  Ballestero: [65, 14, 16, 3.2], Espingardero: [60, 16, 20, 5.0], Rodelero: [110, 12, 2.3, 1.75], Montantero: [140, 21, 3.2, 3.0],
  Perrero: [80, 11, 2.3, 1.9], Atambor: [55, 10, 2.1, 2.6], Alano: [55, 11, 2.6, 1.7], 'Feral hog': [95, 15, 6.5, 3.4],
  'Old Tusker': [135, 20, 7.0, 3.0], 'American crocodile': [145, 22, 3.0, 2.9], Jaguar: [130, 20, 5.0, 3.1],
  // 0.26
  'Land crab': [56, 10, 2.2, 2.3], 'Cave bat': [48, 9, 2.6, 1.8], Boa: [105, 14, 4.4, 4.2], 'Giant crab': [82, 19, 3.4, 3.6],
  Picúa: [48, 9, 3.6, 2.4], Morena: [70, 16, 4, 2.8], Tiburón: [150, 22, 7, 5], Pulpo: [120, 16, 3.4, 3.2], 'The Old Tooth': [1150, 22, 11, 4.2],
}
const ELITE_NEW = ['Montantero', 'Old Tusker', 'American crocodile', 'Jaguar', 'Giant crab', 'Tiburón', 'Pulpo']
const CREATURES = ['Alano', 'Feral hog', 'Old Tusker', 'American crocodile', 'Jaguar', 'Land crab', 'Cave bat', 'Boa', 'Giant crab']
// The SPEC section 2 movement rows: [lunge m/s, track, skid, leap m, circle]
const MOVES = {
  Alano: [11, 0.7, false, 0, true], 'Feral hog': [12, 0.2, true, 0, false], 'Old Tusker': [12.5, 0.2, true, 0, false],
  'American crocodile': [9, 0.5, false, 0, false], Jaguar: [14, 0.8, false, 0.85, true],
  'Land crab': [7, 0.4, false, 0, false], 'Cave bat': [11, 0.7, false, 0.35, true], Boa: [12, 0.4, false, 0, false],
  'Giant crab': [undefined, undefined, false, 0, false], // no lunge: it slams
}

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
check('creature lunge, track, skid, leap and circle rows', () => {
  assert.deepEqual(Object.keys(MOVES).sort(), [...CREATURES].sort())
  for (const [name, row] of Object.entries(MOVES)) {
    const sp = SPECIES[name]
    assert.deepEqual([sp.lunge, sp.track, !!sp.skid, sp.leap ?? 0, !!sp.circle], row, name)
  }
})
check('foeKind: the new elites are elite, the rest foot', () => {
  for (const name of Object.keys(TABLE)) assert.equal(foeKind(name, false), name === 'The Old Tooth' ? 'boss' : ELITE_NEW.includes(name) ? 'elite' : 'foot', name)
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
    assert.equal(!!m.dash, !SPECIES[name].slam, `${name} dashes, a slammer stands`)
  }
})
check('creatures are melee in damage(): a guard on the wrong side never parries a bite (directional cover applies)', () => {
  for (const name of CREATURES) {
    const { s, c, j, m } = fight(name)
    place(s, m, 2); m.zone = 'low'; m.heavy = false
    c.guard = true; c.guardAt = s.time - 0.1; c.guardZone = 'left'; j.hp = 100
    const parries = s.field.parries
    c.damage(15, m)
    assert.equal(s.field.parries, parries, `${name}: a 'left' guard parried a 'low' bite`)
    assert.ok(j.hp < 100, `${name}: the bite lands`)
  }
})
check('attack token: one pack member winds up or lunges at a time (a dash holds the token)', () => {
  for (const squad of ['Dog pack', 'Sounder']) {
    const { c, j } = fight(squad, 3)
    for (const m of c.mobs) m.hp = m.max = 5000
    j.hp = 1e9
    let worst = 0
    run(c, 30, 1 / 60, () => {
      j.hp = 1e9
      worst = Math.max(worst, c.mobs.filter((m) => m.hp > 0 && (m.wind > 0 || m.dash) && m.stun <= 0).length)
    })
    assert.equal(worst, 1, `${squad}: at most one foe winding or dashing (${worst})`)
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
  assert.ok(m.stun <= 0, `a hit does not skid (stun ${m.stun})`)
})
check('dash pace: the hog lunges at 12 m/s over its reach plus the 2.2 m skid overrun', () => {
  const { m } = hogDash()
  const reach = 5 - 0.9 + 2.2
  assert.ok(Math.abs(m.dash.v - 12) < 1e-6 && Math.abs(m.dash.total - reach / 12) < 1e-6, `v ${m.dash.v}, total ${m.dash.total}`)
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
  let stunAtEnd = -1, off = 0
  for (let k = 0; k < 120 && stunAtEnd < 0; k++) {
    c.update(1 / 60)
    if (!m.dash) stunAtEnd = m.stun
    else {
      assert.ok(Math.abs(m.yaw - m.dash.dir) < 1e-9, 'yaw holds the dash direction while the hero moves')
      off = Math.max(off, Math.abs(delta(m.yaw, angle(m, s.j))))
    }
  }
  assert.ok(off > 0.3, `the hog kept its line instead of turning to the hero (${off.toFixed(2)} rad off)`)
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
check('dash: cover inside bite range stops it (a tree between, the hog ending within 1.9 m)', () => {
  const { s, c, j, m } = fight('Feral hog')
  m.hp = m.max = 1000
  place(s, m, 1.8)
  s.barriers.push({ ...step(s.j, s.facing, 0.95), r: 0.25, h: 99, k: 'palm', id: 'bestiary-palm-near' })
  release(s, m)
  j.hp = 100
  let end = -1
  run(c, 1, 1 / 60, () => { if (end < 0 && !m.dash) end = dist(m, s.j) })
  assert.ok(end > 0 && end < 1.9, `the hog ended inside bite range (${end.toFixed(2)})`)
  assert.equal(j.hp, 100, 'no bite across the tree')
})
// A creature released at d metres, the hero (hp 100) still; `each` runs before every frame until the dash ends
function lunge(name, d, heavy = false, each = () => {}) {
  const r = fight(name)
  r.m.hp = r.m.max = 1000
  place(r.s, r.m, d); r.m.heavy = heavy; release(r.s, r.m)
  r.j.hp = 100
  r.c.update(1 / 60)
  for (let f = 0; r.m.dash && f < 200; f++) { each(r); r.c.update(1 / 60) }
  return r
}
check('jump: a ground lunge passes under, the jaguar leap does not', () => {
  assert.equal(lunge('Feral hog', 4, false, (r) => (r.s.air = 0.6)).j.hp, 100, 'the hog misses a jumping hero')
  assert.ok(lunge('Jaguar', 4, false, (r) => (r.s.air = 0.6)).j.hp < 100, 'the jaguar takes a jumping hero')
})
check('Old Tusker: a heavy charge does x1.37 a light one', () => {
  const light = 100 - lunge('Old Tusker', 4).j.hp, heavy = 100 - lunge('Old Tusker', 4, true).j.hp
  assert.ok(light > 0 && Math.abs(heavy - 1.37 * light) < 1e-6, `light ${light}, heavy ${heavy}`)
})
check('a non-skid creature that misses is not stunned (alano)', () => {
  const r = lunge('Alano', 4, false, (q) => { if (!q.moved) { q.moved = true; Object.assign(q.s.j, step(q.s.j, angle(q.m, q.s.j) + Math.PI / 2, 5)) } })
  assert.ok(r.moved, 'the alano dashed')
  assert.equal(r.j.hp, 100, 'the alano missed')
  assert.ok(r.m.stun <= 0, `no skid stun (${r.m.stun})`)
})
check('sidestep 2 m in the wind-up: the hog (track 0.2) misses and skids, the alano (track 0.7) bites', () => {
  for (const [name, d, bites] of [['Feral hog', 4.5, false], ['Alano', 2.5, true]]) {
    const { s, c, j, m } = fight(name)
    m.hp = m.max = 1000
    place(s, m, d)
    m.wind = 0.3; m.windMax = 0.5; m.feinted = true; m.intent = angle(m, s.j); j.hp = 100
    Object.assign(s.j, step(s.j, angle(m, s.j) + Math.PI / 2, 2))
    for (let f = 0; (m.wind > 0 || m.dash) && f < 200; f++) c.update(1 / 60)
    assert.equal(j.hp < 100, bites, `${name} ${bites ? 'bites' : 'misses'}`)
    if (!bites) assert.ok(Math.abs(m.stun - 0.95) < 1e-9, `${name} skids (${m.stun})`)
  }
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
check('alano circles for 1 s: the range holds and it goes round the hero', () => {
  const { s, c, m } = fight('Alano')
  place(s, m, 2); m.timer = 1.5
  const a0 = angle(s.j, m)
  run(c, 1, 1 / 30)
  assert.ok(Math.abs(dist(m, s.j) - 2) < 0.3, `range after 1 s ${dist(m, s.j).toFixed(2)} from 2`)
  assert.ok(Math.abs(delta(a0, angle(s.j, m))) > 0.5, `went round ${delta(a0, angle(s.j, m)).toFixed(2)} rad`)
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

// 9. Kills: one recordDrop each, ilvl = AL (+2 elite) on a dropped item, 0.17 leaf or wood; the Raider unchanged
function kill(name, al) {
  const r = fight(name, 1, al)
  const { s, c, j, m } = r
  const calls = []
  const orig = craft.recordDrop
  craft.recordDrop = (jj, kind, item, band, ilvl) => { calls.push([kind, item]); return orig(jj, kind, item, band, ilvl) }
  try {
    c.rng = () => 0; c.safe = 0
    place(s, m, 2); m.hp = 1
    const leaf = j.inventory.leaf || 0, wood = j.inventory.wood || 0
    c.hit(m, 10, 1, 0)
    return { s, calls, mat: (j.inventory.leaf || 0) - leaf + (j.inventory.wood || 0) - wood, hide: j.inventory.hide || 0 }
  } finally { craft.recordDrop = orig }
}
for (const [name, kind] of [['Raider', 'foot'], ['Alano', 'foot'], ['Feral hog', 'foot'], ['Old Tusker', 'elite'], ['American crocodile', 'elite'], ['Montantero', 'elite']]) {
  check(`${name} kill: one recordDrop (${kind}), ilvl, leaf or wood`, () => {
    const { s, calls, mat, hide } = kill(name, 20)
    assert.equal(calls.length, 1, 'one recordDrop per kill')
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
console.log(`bestiary-check passed: ${passed.length} checks (stats, kinds, zones, guard, dash, skid, cover, heavies, lurk, auras, squads, circle, smoke, kills, tokens, jump, heavy charge, track).`)
