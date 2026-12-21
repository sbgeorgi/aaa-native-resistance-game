// 0.19 Armory: the new stats, conditions and procs end to end through the real combat code (no WebGL).
// Usage: node tools/armory-combat-check.cjs. Gear comes from runtime fixtures inserted into the data lookup tables, so this
// does not depend on the content the other tracks ship. Prints `armory-combat-check: N passed, M failed`.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
const ROOT = path.join(__dirname, '..')
const TS_OPTS = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), TS_OPTS).outputText, file)
const req = (rel) => require(path.join(ROOT, rel))
const { fieldJourney } = req('src/game/field.ts')
const { Simulation } = req('src/game/simulation.ts')
const { angle, step } = req('src/game/world.ts')
const { maxHp } = req('src/game/journey.ts')
const D = req('src/game/items/data.ts'), ST = req('src/game/items/stats.ts')

let pass = 0, fail = 0
function check(name, fn) {
  try { fn(); pass++ } catch (e) { fail++; console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 4).join(' | ')}`) }
}
const near = (a, b, what = '', eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${what} expected ${b}, got ${a}`)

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

// ---------- fixtures: lookup-table entries that only this check uses ----------
D.AFFIX_FAMILY_BY_ID.t_vs_elite = { id: 't_vs_elite', side: 'prefix', kind: 'pct', scale: 1, slots: ['weapon'], stat: 'dmgInc', when: 'vsElite' }
D.AFFIX_FAMILY_BY_ID.t_flat_armor = { id: 't_flat_armor', side: 'suffix', kind: 'flatArmor', scale: 1, slots: ['chest'], stat: 'armor' }
D.ASPECT_BY_ID.t_fury_aspect = { id: 't_fury_aspect', name: 'Aspect of Testing', category: 'offensive', proc: { on: 'hit', effect: 'fury', lo: 50, hi: 50 } }
D.RITE_BY_ID.glyph_r_test = { id: 'glyph_r_test', name: 'Test Rite', tier: 1, on: 'hit', gain: 10 }
D.INVOCATION_BY_ID.glyph_i_test = { id: 'glyph_i_test', name: 'Test Word', tier: 1, cost: 30, effect: 'shield', value: 2.5, cooldown: 0 }
let serial = 0
const item = (baseId, extra = {}) => ({ uid: `T${++serial}`, baseId, ilvl: 1, rarity: 'normal', affixes: [], ...extra })
// A unique on a ring or amulet base that carries the given mods and procs
function unique(base, mods = [], procs = []) {
  const id = `t_unique_${++serial}`
  D.UNIQUE_BY_ID[id] = { id, name: `Fixture ${serial}`, baseId: base, mods, procs }
  return item(base, { rarity: 'unique', uniqueId: id })
}

// A duel with the hero wearing the fixtures. spec: { rings: [[mods, procs], ...], weaponAffix, aspect, word }
function make(spec = {}) {
  const i = new TestInput(), s = new Simulation(fieldJourney('duel', 'Balanced'), i, () => {}, 'duel')
  s.paused = false
  const j = s.j, c = s.combat
  j.settings.difficulty = 'Balanced'
  j.weapon = 1
  const eq = { weapon: item('w_macana', {
    affixes: (spec.weaponAffix ?? []).map((value) => ({ family: 't_vs_elite', side: 'prefix', tier: 1, value })),
    ...(spec.aspect ? { rarity: 'legendary', aspect: { id: spec.aspect, roll: 0.5 } } : {}),
  }) }
  ;(spec.rings ?? []).slice(0, 2).forEach(([mods, procs], k) => { eq[k ? 'ring2' : 'ring1'] = unique('r_brass', mods, procs) })
  if (spec.armor) eq.chest = item('c_jerkin', { affixes: [{ family: 't_flat_armor', side: 'suffix', tier: 1, value: spec.armor }] })
  if (spec.word) eq.helm = item('h_cap', { sockets: ['glyph_r_test', 'glyph_i_test'] })
  j.equipped = eq
  j.gearVersion++
  const foe = c.mobs[0]
  foe.hp = foe.max = 1e6
  Object.assign(foe, step(j, s.facing, 2.0))
  foe.stun = 0; foe.staggered = 0; foe.wind = 0; foe.guard = null; foe.timer = 99
  return { s, c, j, foe, i }
}
// One light committed swing at the foe 2 m ahead; hp the foe lost. Combo, riposte, poise and position are put back every time.
function swing(d, victim = d.foe) {
  const { c, j, s } = d
  Object.assign(victim, step(j, s.facing, 2.0))
  victim.yaw = angle(victim, j)
  victim.stun = 0; victim.staggered = 0; victim.wind = 0; victim.guard = null; victim.poise = 0
  c.stamp = -100; c.zoneHist = []; c.counter = 0; c.strikeDelay = 0; c.safe = 0; j.stamina = 100
  const hp = victim.hp
  c.action(false, false, true, 'top')
  return hp - victim.hp
}
// A hit taken from the foe in melee: hp lost
function taken(d, n = 100) {
  const { c, j, foe } = d
  j.hp = 1000; c.safe = 0; c.guard = false
  c.damage(n, foe)
  return 1000 - j.hp
}
const kill = (d) => { d.foe.hp = 50; d.c.hit(d.foe, 1e6, 0, 0, false) }

// ---------- resolved stats ----------
check('a character with no conditional modifier reads the aggregate object itself', () => {
  const d = make()
  assert.equal(d.c.gear().stats, req('src/game/items/index.ts').aggregateStats(d.j).stats)
})
check('self condition: +40% damage while above 80% life, gone below', () => {
  const d = make({ rings: [[[{ stat: 'dmgInc', value: 40, when: 'healthy' }]]] })
  const base = make()
  const plain = swing(base)
  d.j.hp = maxHp(d.j)
  near(swing(d) / plain, 1.4, 'healthy')
  d.j.hp = maxHp(d.j) * 0.5
  near(swing(d) / plain, 1, 'half life')
})
check('target condition vsElite (an affix): more damage against an elite, none against a foot foe', () => {
  const d = make({ weaponAffix: [50] })
  const plain = swing(make())
  near(swing(d) / plain, 1, 'foot foe')
  d.foe.name = 'Halberdier'
  near(swing(d) / plain, 1.5, 'elite')
})
check('target condition vsElite on critChance: a 100% crit chance against elites only', () => {
  const d = make({ rings: [[[{ stat: 'critChance', value: 75, when: 'vsElite' }, { stat: 'critDamage', value: 50, when: 'vsElite' }]]] })
  const plain = swing(make())
  d.c.rng = () => 0.5 // below 75% crit chance, so a crit whenever the elite conditions apply
  near(swing(d) / plain, 1, 'foot foe never crits')
  d.foe.name = 'Halberdier'
  near(swing(d) / plain, 1.5 + 0.5, 'elite crit 1.5 + 0.5')
})
check('timed condition afterDodge: moveSpeed for 4 s after a dodge', () => {
  const d = make({ rings: [[[{ stat: 'moveSpeed', value: 30, when: 'afterDodge' }]]] })
  assert.equal(d.c.gear().stats.moveSpeed, 0)
  d.c.onDodge()
  assert.equal(d.c.gear().stats.moveSpeed, 30)
  d.s.time += 4.1
  assert.equal(d.c.gear().stats.moveSpeed, 0)
})

// ---------- new stat consumers ----------
check('armor: a hit taken hurts exactly armorReduction less, and armorInc scales the total', () => {
  const plain = taken(make())
  near(plain, 100, 'no armour')
  const d = make({ rings: [[[{ stat: 'armor', value: 300 }]]] })
  near(taken(d), 100 * (1 - ST.armorReduction(300, d.c.al)), 'armour 300')
  const e = make({ rings: [[[{ stat: 'armor', value: 200 }, { stat: 'armorInc', value: 50 }]]] })
  assert.equal(e.c.gear().stats.armor, 300)
  near(taken(e), 100 * (1 - ST.armorReduction(300, e.c.al)), 'armour 200 +50%')
  const f = make({ armor: 90 })
  assert.ok(f.c.gear().stats.armor > 0)
  assert.ok(taken(f) < 100)
})
check('armor: the 0.4 mitigation floor holds when armour and damage reduction would go lower', () => {
  const d = make({ rings: [[[{ stat: 'armor', value: 100000 }, { stat: 'dmgRed', value: 40 }]]] })
  near(ST.armorReduction(100000, d.c.al), 0.5, 'armour capped at half')
  near(taken(d), 40, 'floor 0.4')
  const e = make({ rings: [[[{ stat: 'armor', value: 100000 }]]] })
  near(taken(e), 50, 'armour alone is half')
})
check('thorns: a foe that hits the hero in melee takes the flat damage back', () => {
  const d = make({ rings: [[[{ stat: 'thorns', value: 7 }]]] })
  taken(d, 40)
  near(d.foe.max - d.foe.hp, 7, 'thorns')
  const none = make()
  taken(none, 40)
  near(none.foe.max - none.foe.hp, 0, 'no thorns')
})
check('thorns do not spend the riposte window or take its bonus', () => {
  const d = make({ rings: [[[{ stat: 'thorns', value: 7 }]]] })
  d.c.counter = 1
  taken(d, 40)
  near(d.foe.max - d.foe.hp, 7, 'thorns stay flat')
  assert.ok(d.c.counter > 0, 'the window is still open for the next strike')
})
check('a foe felled by a nova earlier in the swing is not struck again as a corpse', () => {
  const d = make({ rings: [[[], [{ on: 'hit', effect: 'nova', value: 50 }]]] })
  const B = Object.assign(Object.create(Object.getPrototypeOf(d.foe)), d.foe, step(d.j, d.s.facing, 2.3), { index: d.foe.index + 23, hp: 1, max: 1 })
  d.c.mobs.push(B)
  const before = d.s.field.hits
  swing(d)
  assert.equal(B.hp, 0, 'the nova felled B')
  assert.equal(d.s.field.hits - before, 2, 'the strike on the foe and the nova on B, nothing on the corpse')
})
check('lifeOnKill, spiritOnKill and staminaOnKill pay out on a kill; healInc enlarges the heal', () => {
  const d = make({ rings: [[[{ stat: 'lifeOnKill', value: 12 }, { stat: 'spiritOnKill', value: 5 }, { stat: 'staminaOnKill', value: 4 }, { stat: 'healInc', value: 50 }]]] })
  d.j.hp = 10; d.j.spirit = 0; d.j.stamina = 0
  kill(d)
  near(d.j.hp, 10 + 12 * 1.5, 'life on kill with healInc')
  near(d.j.spirit, 5, 'spirit on kill')
  near(d.j.stamina, 4, 'stamina on kill')
  const none = make()
  none.j.hp = 10; none.j.spirit = 0; none.j.stamina = 0
  kill(none)
  assert.equal(none.j.hp, 10)
  assert.equal(none.j.spirit, 0)
})
check('poiseDmg: a hit builds more poise on the foe', () => {
  const d = make({ rings: [[[{ stat: 'poiseDmg', value: 50 }]]] })
  d.foe.poise = 0
  d.c.hit(d.foe, 1, 0, 0)
  near(d.foe.poise, 11 * 1.5, 'poise')
})
check('skillDmg, shieldDur and cooldownRed: a sunburst hits harder, shields longer and is ready sooner', () => {
  const run = (mods) => {
    const d = make(mods ? { rings: [[mods]] } : {})
    const hp = d.foe.hp
    d.c.cool.sunburst = 0
    d.c.power('sunburst', true)
    return { loss: hp - d.foe.hp, shield: d.c.shield, cool: d.c.cool.sunburst }
  }
  const base = run(null), boosted = run([{ stat: 'skillDmg', value: 50 }, { stat: 'shieldDur', value: 100 }, { stat: 'cooldownRed', value: 25 }])
  near(base.loss, 58 * 0.85, 'sunburst 58, Noon Ring x0.85')
  near(boosted.loss / base.loss, 1.5, 'skillDmg')
  near(boosted.shield / base.shield, 2, 'shieldDur')
  near(boosted.cool / base.cool, 0.75, 'cooldownRed')
})

// ---------- events and effects ----------
check('kill proc: a heal of 10% of maximum life on kill', () => {
  const d = make({ rings: [[[], [{ on: 'kill', effect: 'heal', value: 10 }]]] })
  d.j.hp = 10
  kill(d)
  near(d.j.hp, 10 + maxHp(d.j) * 0.1, 'heal')
})
check('eliteKill proc: gold on killing an elite, none on a foot foe', () => {
  const gold = (name, procs) => { const d = make({ rings: [[[], procs]] }); d.foe.name = name; d.j.gold = 0; kill(d); return d.j.gold }
  const procs = [{ on: 'eliteKill', effect: 'gold', value: 25 }]
  assert.equal(gold('Halberdier', procs) - gold('Halberdier', []), 25)
  assert.equal(gold('Officer', procs) - gold('Officer', []), 0)
})
// three foes in a line: A in reach, B 4.5 m behind A, C 4.5 m behind B (9 m from A)
function line(proc) {
  const d = make({ rings: [[[], [proc]]] }), { c, j, s, foe } = d
  const at = (m) => Object.assign(Object.create(Object.getPrototypeOf(foe)), foe, step(j, s.facing, m), { index: foe.index + m * 10, hp: 1e6, max: 1e6 })
  const B = at(6.5), C = at(11)
  c.mobs.push(B, C)
  return { d, A: foe, B, C }
}
check('nova proc: a burst of 50% of the strike hurts a second foe within 5 m, and does not chain to a third', () => {
  const { d, A, B, C } = line({ on: 'hit', effect: 'nova', value: 50 })
  const lossA = swing(d)
  assert.ok(lossA > 0)
  near(1e6 - B.hp, lossA * 0.5, 'B takes half the strike')
  assert.equal(C.hp, 1e6, 'the nova must not chain to C')
  assert.equal(A.max - A.hp, lossA, 'the struck foe is not hit by its own nova')
})
check('no proc chains: a kill proc nova that kills a second foe does not fire that foe\'s kill proc', () => {
  const { d, A, B, C } = line({ on: 'kill', effect: 'nova', value: 50 })
  A.hp = 50; B.hp = B.max = 100
  d.c.hit(A, 1000, 0, 0, false)
  assert.equal(A.hp, 0)
  assert.equal(B.hp, 0, 'the nova (500) killed B')
  assert.equal(C.hp, 1e6, 'B\'s death did not fire a second nova')
})
check('chain proc: the strike leaps to the nearest other foe for 60%, once', () => {
  const { d, B, C } = line({ on: 'hit', effect: 'chain', value: 60 })
  const lossA = swing(d)
  near(1e6 - B.hp, lossA * 0.6, 'B takes 60%')
  assert.equal(C.hp, 1e6)
})
check('fury proc (an aspect): +50% damage for 4 s after a hit, then it ends', () => {
  const d = make({ aspect: 't_fury_aspect' })
  const first = swing(d), second = swing(d)
  near(second / first, 1.5, 'buffed')
  assert.ok(d.c.gear().stats.dmgInc === 50)
  d.s.time += 3.9
  assert.equal(d.c.gear().stats.dmgInc, 50, 'still running at 3.9 s')
  d.s.time += 0.2
  assert.equal(d.c.gear().stats.dmgInc, 0, 'over after 4 s')
  near(swing(d) / first, 1, 'back to base')
})
check('glyph word: the rite earns Offering on each hit and the invocation casts at its cost; offeringGain speeds it', () => {
  const d = make({ word: true })
  swing(d); swing(d)
  assert.ok(d.c.shield <= 0, 'two hits are not enough')
  swing(d)
  assert.ok(d.c.shield > 2.4, `the word cast a shield after three hits (${d.c.shield})`)
  const e = make({ word: true, rings: [[[{ stat: 'offeringGain', value: 100 }]]] })
  swing(e)
  assert.ok(e.c.shield <= 0)
  swing(e)
  assert.ok(e.c.shield > 2.4, 'offeringGain 100% casts after two hits')
})
check('hurt proc ward: +20% damage reduction for 4 s after being hit', () => {
  const d = make({ rings: [[[], [{ on: 'hurt', effect: 'ward', value: 20 }]]] })
  assert.equal(d.c.gear().stats.dmgRed, 0)
  taken(d, 10)
  assert.equal(d.c.gear().stats.dmgRed, 20)
  d.s.time += 4.1
  assert.equal(d.c.gear().stats.dmgRed, 0)
})
check('parry proc and dodge proc: spirit on a parry, stamina on a dodge', () => {
  const d = make({ rings: [[[], [{ on: 'parry', effect: 'spirit', value: 12 }, { on: 'dodge', effect: 'stamina', value: 9 }]]] })
  const { c, j, foe, s } = d
  Object.assign(foe, step(j, s.facing, 2.55)); foe.zone = 'top'
  c.safe = 0; c.guard = true; c.guardAt = s.time - 0.25; c.guardZone = 'top'
  j.spirit = 0
  const before = s.field.parries
  c.damage(22, foe)
  assert.equal(s.field.parries - before, 1, 'it was a parry')
  assert.equal(j.spirit, 12)
  j.stamina = 0
  c.onDodge()
  assert.equal(j.stamina, 9)
})
check('lowLife proc fires once on the crossing below 35% life, not again while low', () => {
  const d = make({ rings: [[[], [{ on: 'lowLife', effect: 'storm', value: 10 }]]] })
  const { c, j, foe } = d
  j.hp = maxHp(j); j.storm = 0; c.safe = 0
  c.damage(maxHp(j) * 0.4, foe)
  assert.equal(j.storm, 0, 'still above 35%')
  c.safe = 0
  c.damage(maxHp(j) * 0.35, foe)
  assert.equal(j.storm, 10, 'crossed below 35%')
  c.safe = 0
  c.damage(1, foe)
  assert.equal(j.storm, 10, 'no second fire while low')
})
check('tick proc fires once a second while foes live', () => {
  const d = make({ rings: [[[], [{ on: 'tick', effect: 'storm', value: 7 }]]] })
  d.j.storm = 0
  d.c.update(0.5)
  assert.equal(d.j.storm, 0)
  d.c.update(0.5)
  assert.equal(d.j.storm, 7)
})
check('stun proc: foes within 4 m are staggered; a skill proc raises a shield', () => {
  const d = make({ rings: [[[], [{ on: 'skill', effect: 'stun', value: 1.2 }, { on: 'storm', effect: 'shield', value: 3 }]]] })
  d.c.cool.sunburst = 0
  d.c.power('sunburst', true)
  assert.ok(d.foe.staggered >= 1.1, `foe staggered (${d.foe.staggered})`)
  const e = make({ rings: [[[], [{ on: 'storm', effect: 'shield', value: 3 }]]] })
  e.j.storm = 100
  e.c.shield = 0
  e.c.power('storm', true)
  assert.ok(e.c.shield >= 3, `storm event shield (${e.c.shield})`)
})

// ---------- 0.24 itemization wave 2: the eight new stats (spec 2.2) ----------
const ring = (...mods) => ({ rings: [[mods]] })
check('dmgMore: the highest entry of a class counts, a lower one beside it adds nothing, and two classes multiply', () => {
  const plain = swing(make())
  near(swing(make(ring({ stat: 'dmgMore', value: 20, more: true }))) / plain, 1.2, 'one gear entry')
  near(swing(make({ rings: [[[{ stat: 'dmgMore', value: 20, more: true }]], [[{ stat: 'dmgMore', value: 10, more: true }]]] })) / plain, 1.2, 'two gear entries: the best only')
  const d = make(ring({ stat: 'dmgMore', value: 20, more: true }))
  d.j.equipped.weapon = { ...d.j.equipped.weapon, brand: { o: 'line', line: 'hunger_reef' } }
  d.j.gearVersion++
  near(swing(d) / plain, 1.2 * 1.12 * (1 - 0.0), 'a weapon line of 12% and a gear entry of 20% multiply')
})
check('execute: a foot foe at or under the share dies; at 20% it lives', () => {
  const d = make(ring({ stat: 'execute', value: 10 }))
  d.foe.hp = d.foe.max * 0.09; d.c.hit(d.foe, 1, 0, 0, false); assert.equal(d.foe.hp, 0, 'foot foe at 9%')
  const e = make(ring({ stat: 'execute', value: 10 }))
  e.foe.hp = e.foe.max * 0.2; e.c.hit(e.foe, 1, 0, 0, false); assert.ok(e.foe.hp > 0, 'foot foe at 20% lives')
})
check('execute: an elite dies at half the share only', () => {
  const mk = (frac) => { const d = make(ring({ stat: 'execute', value: 10 })); d.foe.name = 'Halberdier'; d.foe.hp = d.foe.max * frac; d.c.hit(d.foe, 1, 0, 0, false); return d.foe.hp }
  assert.equal(mk(0.04), 0); assert.ok(mk(0.07) > 0)
  const b = make(ring({ stat: 'execute', value: 10 })); b.foe.boss = true; b.foe.hp = b.foe.max * 0.01; b.c.hit(b.foe, 1, 0, 0, false); assert.ok(b.foe.hp > 0, 'a boss never')
})
check('riposteCrit: a riposte crits at once with 100 added chance and not with none', () => {
  const blow = (spec) => { const d = make(spec); d.c.counter = 1; const hp = d.foe.hp; d.c.hit(d.foe, 100, 0, 0, false); return hp - d.foe.hp }
  near(blow(ring({ stat: 'riposteCrit', value: 100 })) / blow({}), 1.5, 'x1.5 with no crit damage')
})
check('riposteCrit: a riposte swing that already crit is not rolled a second time (review fix)', () => {
  const ripo = (mods) => { const d = make(ring(...mods)); d.c.rng = () => 0; const { c, j, foe, s } = d
    Object.assign(foe, step(j, s.facing, 2.0)); foe.yaw = angle(foe, j); c.stamp = -100; c.zoneHist = []; c.counter = 1; c.strikeDelay = 0; c.safe = 0; j.stamina = 100
    const hp = foe.hp; c.action(false, false, true, 'top'); return hp - foe.hp }
  const crit = { stat: 'critChance', value: 75 }, rc = { stat: 'riposteCrit', value: 100 }
  near(ripo([crit, rc]) / ripo([crit]), 1, 'a swing that crit takes no second crit')
  near(ripo([rc]) / ripo([]), 1.5, 'a swing that did not crit still gets the riposte crit')
})
check('areaInc: Noon Ring (17.5 m) reaches a foe at 19 m only with +20% area; spiritRegen speeds the regeneration', () => {
  const reach = (spec) => { const d = make(spec); Object.assign(d.foe, step(d.j, d.s.facing, 19)); d.c.cool.sunburst = 0; const hp = d.foe.hp; d.c.power('sunburst', true); return hp - d.foe.hp }
  assert.equal(reach({}), 0); assert.ok(reach(ring({ stat: 'areaInc', value: 20 })) > 0)
  const regen = (spec) => { const d = make(spec); d.c.mobs.length = 0; d.c.outOfDanger = 5; d.j.spirit = 0; d.c.update(1); return d.j.spirit }
  assert.ok(regen(ring({ stat: 'spiritRegen', value: 100 })) > regen({}) * 1.5)
})
check('skillCrit: Sunburst crits on a low roll with skillCrit, not without; half the strike crit counts too', () => {
  const burst = (spec, roll) => { const d = make(spec); d.c.rng = () => roll; d.c.cool.sunburst = 0; const hp = d.foe.hp; d.c.power('sunburst', true); return hp - d.foe.hp }
  const plain = burst({}, 0.3)
  near(burst(ring({ stat: 'skillCrit', value: 40 }), 0.3) / plain, 1.5, 'crit at a roll of 30 under 40')
  near(burst(ring({ stat: 'skillCrit', value: 20 }), 0.3) / plain, 1, 'a roll of 30 over 20')
  near(burst(ring({ stat: 'skillCrit', value: 20 }, { stat: 'critChance', value: 20 }), 0.29) / plain, 1.5, '20 + half of 20 = 30')
})
check('life is flat and lifeInc counts half past 150%', () => {
  const base = maxHp(make().j)
  near(maxHp(make(ring({ stat: 'life', value: 60 })).j), base + 60, 'flat life')
  near(maxHp(make(ring({ stat: 'lifeInc', value: 200 })).j) / maxHp(make().j), (1 + 1.75) , 'softLife(200) is 175')
})
check('dodgeWindow stretches the roll: 0.36 s at none, 0.54 s at +50%', () => {
  const roll = (spec) => { const d = make(spec); d.i.press.add('dodge'); d.j.stamina = 100; d.c.dodge = 0; d.s.update(0.001); return d.c.dodge }
  const a = roll({}), b = roll(ring({ stat: 'dodgeWindow', value: 50 }))
  assert.ok(a > 0.3 && b > a * 1.4, `${a} vs ${b}`)
})

console.log(`armory-combat-check: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
