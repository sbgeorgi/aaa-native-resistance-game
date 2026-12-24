// Directional melee checks (0.12.0) driven through the real duel simulation, without WebGL.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { angle, step } = require('../src/game/world.ts')
const { REAR_MULT } = require('../src/game/combat.ts')
const { coverage, matchCombo, COMBOS, pickZone, brainOf, MIRROR } = require('../src/game/zones.ts')
const { STAT_KEYS, HOOK_IDS } = require('../src/game/items/index.ts')
// A stub for Combat.gear(): the given stats over zeroes and the given unique hooks
const gearOf = (stats = {}, hooks = []) => () => ({ stats: { ...Object.fromEntries(Object.keys(STAT_KEYS).map((k) => [k, 0])), ...stats }, activeHooks: new Set(hooks) })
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
function create(mode = 'duel', difficulty = 'Balanced') {
  const i = new TestInput(), overlays = [], s = new Simulation(fieldJourney(mode, difficulty), i, overlay => overlays.push(overlay.type), mode)
  s.paused = false
  s.j.settings.difficulty = difficulty
  s.j.weapon = 1
  return { i, s, overlays }
}
// Foe two metres ahead, no guard, stunned or staggered unless asked
function duel(difficulty) {
  const { s, i } = create('duel', difficulty), foe = s.combat.mobs[0], c = s.combat
  Object.assign(foe, step(s.j, s.facing, 2.0))
  foe.stun = 0; foe.staggered = 0; foe.wind = 0; foe.guard = null
  c.aimAt = 0 // a player who chose the zone: an untouched aim cycles the cuts instead
  return { s, i, c, j: s.j, foe }
}
// Damage done by one committed Macana strike at a foe 2 m ahead
function strike({ guardZ = null, hist = [], counter = 0, staggered = 0, zone = 'top', back = false, ranged = false, gear = null, level = 0, rng = null } = {}) {
  const { c, j, foe } = duel()
  if (gear) c.gear = gear
  if (level) j.level = level
  if (rng) c.rng = rng
  foe.yaw = angle(foe, j) + (back ? Math.PI : 0) // facing the hero, or turned away
  if (ranged) foe.range = 20
  j.stamina = 100
  foe.hp = foe.max = 1000 // a kill would cap the damage read
  foe.guard = guardZ; foe.staggered = staggered
  c.zoneHist = [...hist]; c.counter = counter; c.strikeDelay = 0; c.safe = 0
  const hp = foe.hp
  c.action(false, false, true, zone)
  return hp - foe.hp
}
// One committed light swing through action(), with the foe put 2 m ahead again (knockback and lunge would otherwise whiff)
function swingAt(d, zone) {
  Object.assign(d.foe, step(d.j, d.s.facing, 2.0))
  d.c.strikeDelay = 0; d.c.safe = 0; d.j.stamina = 100
  d.c.action(false, false, true, zone)
}

// 1. Coverage table
assert.equal(coverage('left', 'right'), 1)
assert.equal(coverage('left', 'left'), 0)
assert.equal(coverage('left', 'top'), 0.5)
assert.equal(coverage('thrust', 'top'), 0.35)
assert.equal(coverage('thrust', 'thrust'), 1)
assert.equal(coverage('top', 'low'), 0)

// 2. Half block: a mismatched-adjacent guard takes x0.6 and costs 6 stamina
{
  const { c, j, foe, s } = duel()
  Object.assign(foe, step(j, s.facing, 2.55)); foe.zone = 'left'
  c.safe = 0; c.guard = true; c.guardAt = s.time - 1; c.guardZone = 'top'
  const hp = j.hp, st = j.stamina
  c.damage(22, foe)
  assert.ok(Math.abs((hp - j.hp) - 13.2) < 1e-9, 'half block hp loss')
  assert.equal(st - j.stamina, 6)
}

// 3. Perfect block window: 0.26 s from the guard press, cover must be 1
function parryAfter(dt) {
  const { c, j, foe, s } = duel()
  Object.assign(foe, step(j, s.facing, 2.55)); foe.zone = 'top'
  c.safe = 0; c.guard = true; c.guardAt = s.time - dt; c.guardZone = 'top'
  const before = s.field.parries
  c.damage(22, foe)
  return { parried: s.field.parries - before, counter: c.counter, foe, c }
}
{
  const early = parryAfter(0.25)
  assert.equal(early.parried, 1)
  assert.ok(early.counter > 0)
  assert.equal(parryAfter(0.27).parried, 0)
  // Same timing, but the guard is on the wrong side: no parry
  const { c, j, foe, s } = duel()
  Object.assign(foe, step(j, s.facing, 2.55)); foe.zone = 'left'
  c.safe = 0; c.guard = true; c.guardAt = s.time - 0.1; c.guardZone = 'left'
  const before = s.field.parries
  c.damage(22, foe)
  assert.equal(s.field.parries - before, 0, 'parry needs full cover')
}

// 4. Riposte: the parry's counter turns the next hit into x2.1
{
  const { c, foe } = parryAfter(0.25)
  const hp = foe.hp
  c.hit(foe, 10, 1, 0, false)
  assert.equal(hp - foe.hp, 21)
}

// 5. Combo matcher: every sequence resolves to its finisher; a repeated top does not
assert.equal(COMBOS.length, 7)
assert.equal(matchCombo(['right', 'left'], 'top').id, 'tidecutter')
assert.equal(matchCombo(['top', 'top'], 'top'), null)
for (const combo of COMBOS) assert.equal(matchCombo(combo.seq.slice(0, -1), combo.seq.at(-1)).id, combo.id, combo.id)

// 6. Takedown: a light strike on a staggered foe within 2.6 m is x2.2
{
  const plain = strike({ staggered: 0 })
  const takedown = strike({ staggered: 2 })
  assert.ok(plain > 0)
  assert.ok(Math.abs(takedown / plain - 2.2) < 1e-6, 'takedown multiplier')
}

// 7. Poise break: three 6-knock hits stagger a non-boss foe (26 + 26 + 26 >= 60)
{
  const { c, foe } = duel()
  c.hit(foe, 10, 6); c.hit(foe, 10, 6)
  assert.equal(foe.staggered, 0)
  c.hit(foe, 10, 6)
  assert.ok(foe.staggered > 0, 'poise break')
}

// 8. Feint: a guard press before 40% of a non-heavy windup cancels it for 5 stamina
{
  const { c, i, j } = duel()
  j.stamina = 50
  c.pending = { left: 0.2, total: 0.25, heavy: false, wave: false, zone: 'top' }
  i.press.add('guard')
  c.update(0)
  assert.equal(c.pending, null)
  assert.equal(j.stamina, 45)
}

// 9. Whiff: a swing that hits nothing opens a window; a nearby mob's swing timer is clamped to 0.3
{
  const { c, j, foe, s } = duel()
  Object.assign(foe, step(j, s.facing + 3, 30))
  j.stamina = 100
  c.strikeDelay = 0
  c.action(false, false, true, 'top')
  assert.ok(c.whiffUntil > s.time, 'whiff window')
  Object.assign(foe, step(j, s.facing + 0.2, 3))
  foe.timer = 1
  c.update(0)
  assert.equal(foe.timer, 0.3)
}

// 10. Mob guard: full cover takes x0.25; the unguarded foe takes the full hit
const plainHit = strike({ guardZ: null })
const coveredHit = strike({ guardZ: 'top' })
assert.ok(Math.abs(coveredHit - plainHit * 0.25) < 1e-6, 'mob full guard x0.25')

// 10b. Never aimed, the Macana cycles its cuts and what is drawn is what resolves; a chosen aim is kept however old
{
  const cut = (aimAt) => {
    const d = duel()
    d.c.aimAt = aimAt; d.c.stamp = -9
    d.j.stamina = 100; d.c.strikeDelay = 0; d.foe.hp = d.foe.max = 1000
    d.c.action(false, false, true)
    assert.equal(d.foe.hitZone, MIRROR[d.c.shownZone], 'drawn zone resolves')
    return d.c.shownZone
  }
  assert.equal(cut(-9), 'right')
  assert.equal(cut(-8), 'top')
}

// 11. Unblockable finisher (Tidecutter) ignores mob guard
assert.ok(Math.abs(strike({ guardZ: 'top', hist: ['right', 'left'] }) - strike({ hist: ['right', 'left'] })) < 1e-6, 'unblockable ignores guard')

// 12. Master Strike (first strike after a riposte) ignores mob guard and keeps x2.1
{
  const plainMaster = strike({ counter: 2.4 })
  assert.ok(Math.abs(strike({ guardZ: 'top', counter: 2.4 }) - plainMaster) < 1e-6, 'master ignores guard')
  assert.ok(Math.abs(plainMaster / plainHit - 2.1) < 1e-6, 'master keeps x2.1')
}

// 13. Story rails: a mismatched guard still blocks at x0.6 on Story and costs 6 stamina; Balanced takes it in full
{
  const story = duel('Story')
  Object.assign(story.foe, step(story.j, story.s.facing, 2.55)); story.foe.zone = 'left'
  story.c.safe = 0; story.c.guard = true; story.c.guardAt = story.s.time - 1; story.c.guardZone = 'left'
  const hp = story.j.hp, st = story.j.stamina
  story.c.damage(22, story.foe)
  assert.ok(Math.abs((hp - story.j.hp) - 22 * 0.5 * 0.6) < 1e-9, 'story mismatch blocks at half rate')
  assert.equal(st - story.j.stamina, 6)

  const balanced = duel('Balanced')
  Object.assign(balanced.foe, step(balanced.j, balanced.s.facing, 2.55)); balanced.foe.zone = 'left'
  balanced.c.safe = 0; balanced.c.guard = true; balanced.c.guardAt = balanced.s.time - 1; balanced.c.guardZone = 'left'
  const bhp = balanced.j.hp
  balanced.c.damage(22, balanced.foe)
  assert.ok(Math.abs((bhp - balanced.j.hp) - 22) < 1e-9, 'mismatch takes full damage off Story')
  assert.equal(brainOf('Officer', false, true).guard, brainOf('Officer', false, false).guard * 0.5)
}

// 14. Mob zone roll: the stub decides the zone; Halberdiers favour the thrust
assert.equal(pickZone('Officer', 0), 'top')
assert.equal(pickZone('Officer', 0.99), 'low')
assert.equal(pickZone('Halberdier', 0.9), 'thrust')

// 15. Guard poise: a fully covered hit on a mob adds 16 structure on top of the normal 11
{
  const plain = duel(), guarded = duel()
  for (const [d, g] of [[plain, null], [guarded, 'top']]) {
    d.j.stamina = 100; d.foe.guard = g; d.c.zoneHist = []; d.c.counter = 0; d.c.strikeDelay = 0; d.c.safe = 0
    d.c.action(false, false, true, 'top')
  }
  assert.equal(guarded.foe.poise - plain.foe.poise, 16, 'guard poise')
}

// 16. Chain: four plain swings keep the last three zones; Sun Crown resolves on the fourth (thrust after top, right, low)
{
  // The foes get 1000 hp so a kill never caps the damage read below
  const d = duel()
  d.foe.hp = d.foe.max = 1000
  for (const z of ['top', 'top', 'top', 'top']) swingAt(d, z)
  assert.equal(d.c.zoneHist.length, 3, 'chain keeps the last three zones')
  const e = duel()
  e.foe.hp = e.foe.max = 1000
  for (const z of ['top', 'right', 'low']) swingAt(e, z)
  const before = e.foe.hp
  swingAt(e, 'thrust')
  assert.equal(e.c.strikeZone, 'top', 'sun crown resolves to its top zone')
  assert.equal(e.c.zoneHist.length, 0, 'a named combo clears the chain')
  assert.ok(Math.abs((before - e.foe.hp) / strike({ zone: 'thrust' }) - 52 / 15) < 1e-6, 'sun crown damage ratio')
  // 0.17: the same ratio through the §4.3 power equation with gear (dmgInc multiplies the named and the plain strike alike)
  const gd = gearOf({ dmgInc: 30 }), f = duel()
  f.c.gear = gd
  f.foe.hp = f.foe.max = 1000
  for (const z of ['top', 'right', 'low']) swingAt(f, z)
  const fb = f.foe.hp
  swingAt(f, 'thrust')
  assert.ok(Math.abs((fb - f.foe.hp) / strike({ zone: 'thrust', gear: gd }) - 52 / 15) < 1e-6, 'sun crown damage ratio with gear')
}

// 17. Chain expiry: the zones clear once the 1.15 s window has passed without a hit
{
  const d = duel()
  swingAt(d, 'top'); swingAt(d, 'right')
  assert.equal(d.c.zoneHist.length, 2)
  Object.assign(d.foe, step(d.j, d.s.facing + 3, 30))
  d.c.update(1.2)
  assert.equal(d.c.zoneHist.length, 0, 'chain expires')
}

// 18. Named combos: Iron Break sets hitstop 0.09; Serpent Coil knocks the survivor down (stun 1 s, windup cancelled)
{
  const d = duel()
  swingAt(d, 'top'); swingAt(d, 'top')
  d.c.impact = 0
  swingAt(d, 'low')
  assert.equal(d.c.strikeZone, 'low')
  assert.ok(d.c.impact >= 0.09 - 1e-9, 'iron break hitstop')
  const e = duel()
  e.foe.hp = e.foe.max = 1000
  swingAt(e, 'thrust'); swingAt(e, 'low'); swingAt(e, 'top')
  assert.ok(e.foe.stun >= 1 - 1e-9, 'serpent knockdown')
  assert.equal(e.foe.wind, 0)
}

// 19. Feint window closes at 40%: a guard press with 30% of the windup left keeps the swing
{
  const { c, i, j } = duel()
  j.stamina = 50
  c.pending = { left: 0.075, total: 0.25, heavy: false, wave: false, zone: 'top' }
  i.press.add('guard')
  c.update(0)
  assert.ok(c.pending, 'late press keeps the windup')
  assert.equal(j.stamina, 50)
}

// 20. Mob feint: a covered non-heavy windup pulls back once when the roll passes
{
  const { c, foe, j, s } = duel()
  Object.assign(foe, step(j, s.facing, 2.0))
  foe.zone = 'left'; foe.seen = 'right'; foe.wind = 0.3; foe.heavy = false; foe.feinted = false; foe.reactT = 5
  c.rng = () => 0
  c.update(0)
  assert.equal(foe.wind, 0, 'feint cancels the windup')
  assert.equal(foe.timer, foe.interval * 0.5, 'feint resets the timer')
}

// 21. Mouse aim: a quick flick sets the zone with no button held (hover, as in the combat lab); slow drift does not
{
  const { c, i } = duel()
  c.aim = 'top'
  i.flick = { x: 30, z: 4 }
  c.update(1 / 60)
  assert.equal(c.aim, 'right', 'hover flick right aims right')
  i.flick = { x: -2, z: 28 }
  c.update(1 / 60)
  assert.equal(c.aim, 'low', 'hover flick down aims low')
  i.flick = { x: 6, z: -5 }
  c.update(1 / 60)
  assert.equal(c.aim, 'low', 'slow drift keeps the zone')
}

// 22. Struck side for the hit and block reactions: a swing lands on the defender's mirrored side
{
  const d = duel()
  d.foe.hp = d.foe.max = 1000
  swingAt(d, 'right')
  assert.equal(d.foe.hitZone, 'left', 'a right swing lands on the foe\'s left')
  d.foe.guard = 'left'; d.foe.blockFx = 0; d.foe.stun = 0; d.foe.staggered = 0; d.foe.wind = 0
  swingAt(d, 'right')
  assert.ok(d.foe.blockFx > 0, 'a covered swing sets the foe block recoil')
  d.foe.guard = null; d.foe.stun = 0; d.foe.staggered = 0; d.foe.wind = 0
  Object.assign(d.foe, step(d.j, d.s.facing, 2.0))
  d.j.flags.push('p_drowned'); d.j.spirit = 100; d.c.strikeDelay = 0; d.c.safe = 0
  const hp = d.foe.hp
  d.c.action(false, true)
  assert.ok(d.foe.hp < hp, 'the spirit cast lands')
  assert.equal(d.foe.hitZone, undefined, 'a spirit cast clears the foe\'s last blade side')
  const { c, j, foe, s } = duel()
  Object.assign(foe, step(j, s.facing, 2.55)); foe.zone = 'left'
  c.safe = 0; c.guard = false
  c.damage(10, foe)
  assert.equal(c.hitZone, 'right', 'a foe left swing lands on the hero\'s right')
  assert.equal(c.blockFx, 0, 'an unguarded hit is no block')
  c.safe = 0
  c.damage(5)
  assert.equal(c.hitZone, null, 'a ranged or world hit clears the last blade side')
}

// Rear strike: a cut into a turned back lands x1.3; guards, ranged foes and fronts are unchanged
{
  const front = strike(), back = strike({ back: true })
  assert.ok(front > 0 && Math.abs(back - front * REAR_MULT) < 1e-6, `rear x${REAR_MULT}: front ${front}, back ${back}`)
  assert.ok(Math.abs(strike({ back: true, ranged: true }) - strike({ ranged: true })) < 1e-6, 'ranged foes get no rear bonus')
}
// 21. 0.17 gear (SPEC2 §4.3): Macana at L1 strikes exactly 42 with no gear, and each stat acts at its consumer
{
  const boom = () => { throw new Error('no critChance must mean no crit roll') }
  assert.equal(strike({ level: 1, rng: boom }), 42, 'Macana L1 strike is exactly 42')
  assert.ok(Math.abs(strike({ level: 2 }) - 42 * 1.075) < 1e-9, 'L2 strike is 42 x 1.075')
  assert.ok(Math.abs(strike({ level: 1, gear: gearOf({ dmgInc: 20 }) }) - 42 * 1.2) < 1e-9, 'dmgInc multiplies the strike')
  const critGear = gearOf({ critChance: 10, critDamage: 40 })
  assert.ok(Math.abs(strike({ level: 1, gear: critGear, rng: () => 0 }) - 42 * 1.9) < 1e-9, 'a crit is x(1.5 + critDamage/100)')
  assert.equal(strike({ level: 1, gear: critGear, rng: () => 0.5 }), 42, 'a missed crit roll leaves the strike')
  const { c } = duel()
  c.gear = gearOf({ attackSpeed: 25 })
  c.strikeDelay = 0; c.safe = 0
  c.action(false, false, true, 'top')
  assert.ok(Math.abs(c.strikeDelay - require('../src/game/combat-flow.ts').FLOW.lightRecovery / 1.25) < 1e-9, 'attackSpeed shortens the strike delay')
  const taken = (gear, guard) => {
    const { c, j } = duel()
    c.gear = gear; c.safe = 0; c.guard = guard; j.hp = 100
    c.damage(20)
    return 100 - j.hp
  }
  assert.ok(Math.abs(taken(gearOf(), true) - 6.8) < 1e-9, 'a plain block takes x0.34')
  assert.ok(Math.abs(taken(gearOf({ blockMit: 30, dmgRed: 10 }), true) - 20 * 0.34 * 0.7 * 0.9) < 1e-9, 'blockMit and dmgRed on a block')
  assert.ok(Math.abs(taken(gearOf({ blockMit: 60, dmgRed: 60 }), true) - 20 * 0.34 * 0.4) < 1e-9, 'item mitigation floors at 0.4 (H13)')
  assert.ok(Math.abs(taken(gearOf({ dmgRed: 25 }), false) - 15) < 1e-9, 'dmgRed on an open hit')
  const riposte = (gear) => {
    const { c, foe } = duel()
    c.gear = gear; foe.hp = foe.max = 1000; c.counter = 1
    c.hit(foe, 10, 1, 0)
    return 1000 - foe.hp
  }
  assert.ok(Math.abs(riposte(gearOf({ riposteDmg: 50 })) - 31.5) < 1e-9, 'riposte is 2.1 x (1 + riposteDmg)')
  assert.ok(Math.abs(riposte(gearOf({ riposteDmg: 50 }, ['riposte_x3'])) - 48) < 1e-9, 'riposte_x3 replaces 2.1 with 3.2 (H12)')
}

// 22. Unique hooks (SPEC2 §6.6): each hook changes only the value at its own call site
{
  const probes = {
    strike: (g) => strike({ level: 1, gear: g }),
    rear: (g) => strike({ level: 1, gear: g, back: true }),
    riposte: (g) => { const { c, foe } = duel(); c.gear = g; foe.hp = foe.max = 1000; c.counter = 1; c.hit(foe, 10, 1, 0); return 1000 - foe.hp },
    storm: (g) => { const { c, j } = duel(); c.gear = g; j.storm = 0; c.stormGain(10); return j.storm },
    slip: (g) => { const { c, j } = duel(); c.gear = g; j.stamina = 0; c.slip(); return j.stamina },
    block: (g) => { const { c, j } = duel(); c.gear = g; c.safe = 0; c.guard = true; j.hp = 100; c.damage(20); return 100 - j.hp },
    parry: (g) => {
      const { c, j, foe, s } = duel()
      c.gear = g; Object.assign(foe, step(j, s.facing, 2.55)); foe.zone = 'top'
      c.safe = 0; c.guard = true; c.guardAt = s.time - 0.27; c.guardZone = 'top'
      const before = s.field.parries
      c.damage(22, foe)
      return s.field.parries - before
    },
    sunburst: (g) => { const { c, foe } = duel(); c.gear = g; foe.hp = foe.max = 1000; c.cool.sunburst = 0; c.power('sunburst', true); return 1000 - foe.hp },
    // a kill with no drop (rng 0.99): gold, hp, storm
    kill: (g) => {
      const { c, j, foe } = duel()
      c.gear = g; c.rng = () => 0.99; foe.hp = 1; j.gold = 0; j.hp = 50; j.storm = 0
      c.hit(foe, 10, 1, 0)
      return `${j.gold}/${j.hp}/${j.storm}`
    },
    feint: (g) => {
      const { c, i, j } = duel()
      c.gear = g; j.stamina = 50
      c.pending = { left: 0.2, total: 0.25, heavy: false, wave: false, zone: 'top' }
      i.press.add('guard')
      c.update(0)
      return j.stamina
    },
    // a heavy blow on one foe, read on a second foe a metre away
    shock: (g) => {
      const { s, i } = create('gauntlet'), c = s.combat, [a, b, far] = c.mobs
      i.reset()
      c.gear = g; c.safe = 0
      Object.assign(a, step(s.j, s.facing, 2)); Object.assign(b, step(a, s.facing, 1)); Object.assign(far, step(s.j, s.facing, 40))
      for (const m of c.mobs) m.hp = m.max = 1000
      c.hit(a, 50, 7, 0)
      return 1000 - b.hp
    },
  }
  // Call sites per hook; grapple (tide_grapple_pulse) and sailing (sail_speed_plus) are not probed here
  const sites = {
    parry_window_plus: ['parry'], riposte_x3: ['riposte'], rear_bonus_1_5: ['rear'], sunburst_power_plus: ['sunburst'],
    storm_double: ['storm', 'kill'], block_full: ['block'], slip_stamina: ['slip'], sail_speed_plus: [], xp_gold_split: ['kill'],
    shockwave_on_knock: ['shock'], kill_pulse: ['kill'], life_on_kill: ['kill'], feint_refund_crit: ['feint'], tide_grapple_pulse: [],
  }
  // Hooks with a number (uniques.ts); parry_window_plus widens the window past the probe's 0.27 s, xp_gold_split lifts kill gold
  const acting = ['parry_window_plus', 'xp_gold_split', 'riposte_x3', 'rear_bonus_1_5', 'sunburst_power_plus', 'storm_double', 'block_full', 'slip_stamina', 'kill_pulse', 'life_on_kill', 'feint_refund_crit', 'shockwave_on_knock']
  assert.deepEqual(Object.keys(sites).sort(), [...HOOK_IDS].sort(), 'every hook has a call-site entry')
  const base = Object.fromEntries(Object.entries(probes).map(([k, f]) => [k, f(gearOf())]))
  for (const h of HOOK_IDS) {
    const changed = Object.entries(probes).filter(([k, f]) => f(gearOf({}, [h])) !== base[k]).map(([k]) => k)
    assert.deepEqual(changed.filter((k) => !sites[h].includes(k)), [], `${h} changes only its own call site`)
    if (acting.includes(h)) assert.ok(changed.length > 0, `${h} changes its call site`)
  }
  // feint_refund_crit: the feint is free and the next strike crits
  const { c, i, j, foe } = duel()
  c.gear = gearOf({}, ['feint_refund_crit']); j.level = 1; j.stamina = 50
  c.pending = { left: 0.2, total: 0.25, heavy: false, wave: false, zone: 'top' }
  i.press.add('guard')
  c.update(0)
  Object.assign(foe, step(j, c.sim.facing, 2.0)); foe.yaw = angle(foe, j); foe.hp = foe.max = 1000; foe.guard = null
  c.strikeDelay = 0; c.safe = 0
  c.action(false, false, true, 'top')
  assert.ok(Math.abs(1000 - foe.hp - 42 * 1.5) < 1e-9, 'the strike after a feint crits')
  assert.equal(c.feintCrit, false, 'the feint crit is spent')
}
// 23. Area level, drops and the weapon gate (SPEC2 C3, C4, §9.2)
{
  const { foeHp, foePower, killXp, storyFoeScale } = require('../src/game/progression.ts')
  const fight = (name, al) => {
    const { s } = create('duel'), c = s.combat
    c.mobs = []
    c.start(name, 1, s.j, 'optional', '', al)
    return { s, c, m: c.mobs[0] }
  }
  const r1 = fight('Raider', 1).m
  assert.deepEqual([r1.max, r1.power], [70, 11], 'AL1 Raider has the live stats')
  assert.equal(fight('Ironclad', 1).m.max, 145, 'AL1 Ironclad has the live hp')
  const r20 = fight('Raider', 20).m
  const sc20 = storyFoeScale(20), sc25 = storyFoeScale(25)
  assert.deepEqual([r20.max, r20.power], [Math.round(70 * sc20.hp), Math.round(11 * sc20.power)], 'story foes scale by AL')
  assert.ok(r20.max > 70 * 1.5 && r20.power > 11 * 1.5, 'story foes at AL 20 are above the act-3 live numbers')
  assert.equal(fight('Ironclad', 25).m.max, Math.round(145 * sc25.hp), 'story elites keep kind x1')
  assert.equal(fight('Captain Vela', 25).m.max, Math.round(220 * sc25.bossHp), 'story bosses skip the act multiplier')
  assert.equal(fight('Ironclad', 41).m.max, foeHp(145, 'elite', 41), 'Tide elites are x2')
  assert.equal(fight('Ironclad', 41).m.power, foePower(22, 41, 'elite'), 'Tide foes use the endgame power')
  // A kill at AL 20 pays its kill XP, rolls a drop and a currency orb (rng 0), and the item is picked up after the fight
  const { s, c, m } = fight('Raider', 20), j = s.j
  j.level = 20; j.xp = 0; j.stash = []
  const inv = j.inventory.orb_transmute || 0
  c.rng = () => 0; c.safe = 0
  Object.assign(m, step(j, s.facing, 2)); m.hp = 1
  c.hit(m, 10, 1, 0)
  assert.equal(j.xp, Math.round(killXp(20, 'foot') * require('../src/game/progression.ts').overlevelMult(20, 20)), 'kill XP is killXp(AL) through xp(), the overlevel factor by the level of the fight (0.25)')
  assert.equal(s.groundItems.length, 1, 'the kill dropped an item')
  assert.equal(s.groundItems[0].item.ilvl, 20, 'drop ilvl is the fight AL')
  assert.equal(j.inventory.orb_transmute, inv + 1, 'the currency roll paid an orb')
  s.pickUp(0)
  s.time += 3 // 0.27: a new drop is seen to land before walking takes it
  s.pickUp(0)
  assert.deepEqual([s.groundItems.length, j.stash.length], [0, 1], 'the item is picked up out of battle')
  // Ground items (SPEC2 §9.1): at most 40 (0.26: 16 was for the old, thinner packs), the lowest rarity goes first; out of battle an unpicked drop expires at 60 s
  {
    const { GROUND_TTL_S } = require('../src/game/simulation.ts')
    const lie = (rarity, uid, age = 0) => ({ item: { uid, baseId: 'r_brass', ilvl: 1, rarity, affixes: [] }, x: j.x + 50, z: j.z, age })
    s.groundItems.push(lie('unique', 'u0', 5), ...Array.from({ length: 40 }, (_, k) => lie('normal', 'n' + k, k)))
    s.pickUp(0)
    assert.equal(s.groundItems.length, 40, 'the ground holds at most 40 drops')
    assert.ok(s.groundItems.some((g) => g.item.uid === 'u0') && !s.groundItems.some((g) => g.item.uid === 'n39'), 'the cap drops the oldest plain item, never the unique')
    s.groundItems.splice(0, s.groundItems.length, lie('rare', 'r0', GROUND_TTL_S - 1))
    s.pickUp(0.5)
    assert.equal(s.groundItems.length, 1, 'a drop lies until its beam has faded')
    s.pickUp(0.6)
    assert.equal(s.groundItems.length, 0, 'an unpicked drop expires at GROUND_TTL_S')
  }
  // Rings: Equip and compare honour the chosen ring slot (ring2 with both worn); a locked item refuses salvage
  {
    const { equipItem, salvageItem, compareItemWithEquipped } = require('../src/game/items/index.ts')
    const { toggleLock } = require('../src/game/items/craft.ts')
    const ring = (uid, baseId = 'r_brass') => ({ uid, baseId, ilvl: 10, rarity: 'normal', affixes: [] })
    const r = { level: 30, equipped: { ring1: ring('a'), ring2: ring('b', 'r_coral') }, stash: [ring('c')], inventory: {}, gearVersion: 0 }
    assert.deepEqual([compareItemWithEquipped(r, ring('c')).length, compareItemWithEquipped(r, ring('c'), 'ring2').length > 0], [0, true], 'compare reads the chosen ring slot')
    assert.ok(equipItem(r, r.stash[0], 'ring2').ok, 'a ring equips into ring2')
    assert.deepEqual([r.equipped.ring1.uid, r.equipped.ring2.uid, r.stash[0].uid], ['a', 'c', 'b'], 'ring2 is swapped, ring1 stays')
    assert.ok(!equipItem(r, r.stash[0], 'weapon').ok, 'a ring does not fit the weapon slot')
    assert.ok(toggleLock(r, 'b').ok && r.stash[0].locked && r.gearVersion === 2, 'Lock replaces the item and bumps gearVersion')
    assert.equal(salvageItem(r, 'b'), null, 'a locked item cannot be salvaged')
    toggleLock(r, 'b')
    assert.ok(salvageItem(r, 'b'), 'an unlocked item salvages')
    r.inventory.tidestone = 9999
    r.stash.push(ring('d'))
    assert.ok(salvageItem(r, 'd') && r.inventory.tidestone === 9999, 'salvage stops at the 9999 stock cap the save validator accepts')
  }
  // Weapon gate: the Toledo sabre needs its flag and level 18; the school follows through selectSchool
  const g = create('duel').s
  g.j.flags.push('itana_free'); g.j.level = 1
  g.setWeapon(6)
  assert.equal(g.j.weapon, 1, 'below reqLevel the weapon is refused')
  g.j.level = 18
  g.setWeapon(6)
  assert.deepEqual([g.j.weapon, g.j.equipped.weapon.baseId], [6, 'w_toledo'], 'at reqLevel the school and the weapon slot change together')
}
console.log('Gear checks passed: Macana L1 42, dmgInc, crit, attackSpeed, blockMit and dmgRed with the 0.4 floor, riposte, and each unique hook only at its call site.')

console.log('Combat checks passed: zone coverage, half block, parry window, riposte, seven combos, takedown, poise break, feint, whiff punish, mob guard and poise, unblockable and master strikes, chain and expiry, named hitstop and knockdown, Story rails, zone rolls, mouse flick aim, struck side, rear strike.')

// World hits and cover (0.16): scenery never feeds the combat numbers, and solid things stop a blow
{
  const { barrierId } = require('../src/game/scars.ts')
  const wall = (s, k, at, extra) => { const p = step(s.j, s.facing, at); const b = { ...p, r: 0.5, h: 99, k, id: barrierId(2, p.x, p.z, k), ...extra }; s.barriers.push(b); return b }
  const far = (s) => { for (const m of s.combat.mobs) Object.assign(m, { x: 900, z: 900 }) }
  const read = (s) => JSON.stringify([s.j.stamina, s.combat.whiffUntil, s.combat.zoneHist, s.combat.chainT, s.combat.combo, s.j.xp, s.combat.slow])
  const whiff = (withPalm) => {
    const { s } = create('duel'), c = s.combat, j = s.j; s.islandId = 2; far(s)
    if (withPalm) wall(s, 'palm', 1.5)
    c.strikeDelay = 0; c.safe = 0; j.stamina = 100
    c.action(false, false, true, 'top')
    return { s, read: read(s) }
  }
  const air = whiff(false), tree = whiff(true)
  assert.equal(tree.read, air.read, 'a swing at a palm leaves stamina, whiffUntil and zoneHist exactly as an open-air whiff')
  assert.equal(tree.s.barriers[0].s, 1, 'and the palm was marked')
  assert.ok(tree.s.combat.whiffUntil > tree.s.time, 'a scenery-only swing still opens the whiff window')
  // a foe behind a tall boulder is not in the strike list; behind a low one it is
  const behind = (h) => {
    const { s, c, j, foe } = duel()
    s.islandId = 2
    foe.hp = foe.max = 1000
    Object.assign(foe, step(j, s.facing, 2.3))
    const b = wall(s, 'boulder', 1.2, { r: 0.6 }); b.h = h === 'tall' ? s.floor(b) + 2.5 : s.floor(b) + 0.3
    c.strikeDelay = 0; c.safe = 0; j.stamina = 100
    c.action(false, false, true, 'top')
    return foe.hp
  }
  assert.equal(behind('tall'), 1000, 'a foe behind a tall boulder is not struck')
  assert.ok(behind('low') < 1000, 'a low boulder is no cover')
  // cover and height for foes' blows, shove stops at barriers and the shoreline
  const { s } = create('duel'), j = s.j, foe = { x: 0, z: 0 }
  Object.assign(foe, step(j, s.facing, 3))
  assert.ok(!s.blocked(foe, j, true), 'open ground is open')
  const b = wall(s, 'hut', 1.5, { r: 0.8 })
  assert.ok(s.blocked(foe, j, true) && s.blocked(j, foe, false), 'a hut is cover from both sides')
  s.barriers.splice(0)
  const floor = s.floor; s.floor = (p) => (Math.hypot(p.x - j.x, p.z - j.z) > 2 ? 3 : 0)
  assert.ok(s.blocked(foe, j, true) && !s.blocked(foe, j, false), 'a step of 1.6 m or more stops a melee blow, not a shot')
  s.floor = (p) => (Math.hypot(p.x - j.x, p.z - j.z) > 2 ? -2 : 0)
  assert.ok(!s.shove(j, foe) && s.shove(foe, j), 'a foe is stopped at the shoreline but may walk out of it')
  s.floor = floor
  const edge = wall(s, 'palm', 5), to = { x: edge.x + 0.1, z: edge.z }
  s.shove(foe, to)
  assert.ok(Math.hypot(to.x - edge.x, to.z - edge.z) >= edge.r + 0.31 - 1e-9, 'knockback is pushed out of a trunk')
}
console.log('World hit checks passed: a swing at scenery leaves the combat numbers as a whiff, tall cover stops a blow, a low rock does not, floor steps, shoreline and trunk stops.')

// Foe weight: knockback momentum, walls, corpses, footwork, the front kick
const { dist, delta } = require('../src/game/world.ts')
{
  // one foe (or n copies) on open flat ground, the hero safe from them
  const open = (n = 1) => {
    const d = duel(), { s, c, foe } = d
    s.floor = () => 0; s.barriers = []; c.safe = 1e9
    c.mobs = Array.from({ length: n }, (_, k) => k ? { ...foe, index: foe.index + k } : foe)
    foe.hp = foe.max = 1000
    return d
  }
  const run = (d, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds - 1e-9; t += dt) { d.s.time += dt; d.c.safe = 1e9; d.c.update(dt) } }
  for (const knock of [2, 7]) for (const dt of [1 / 60, 0.05]) {
    const d = open(), from = { x: d.foe.x, z: d.foe.z }
    d.c.hit(d.foe, 1, knock, d.s.facing)
    assert.ok(dist(from, d.foe) < 1e-9, 'a blow does not teleport the foe')
    d.foe.stun = 99
    run(d, 1, dt)
    assert.ok(Math.abs(dist(from, d.foe) - Math.min(knock * 0.12, 2.2)) < 0.03, `knock ${knock} at dt ${dt} travels ${dist(from, d.foe)}`)
  }
  { // water holds a foe where it stands; a wall behind it staggers it
    const d = open(), from = { x: d.foe.x, z: d.foe.z }
    d.s.floor = (p) => dist(p, from) > 1e-6 ? -2 : 0
    d.c.hit(d.foe, 1, 7, d.s.facing); d.foe.stun = 99
    run(d, 0.5)
    assert.deepEqual([dist(from, d.foe) < 1e-9, d.foe.kx, d.foe.kz], [true, 0, 0], 'into water: no move, no momentum left')
    const w = open(), at = step(w.foe, w.s.facing, 0.8)
    w.s.barriers = [{ x: at.x, z: at.z, r: 0.45, h: 4 }]
    w.c.hit(w.foe, 1, 7, w.s.facing); w.foe.wind = 0.4; w.foe.stun = 0.62
    run(w, 0.05)
    assert.ok(w.foe.staggered > 0.8 && w.foe.wind === 0 && w.foe.hp === 999, 'a heavy knock into a wall staggers, without damage')
  }
  { // a foe knocked into another passes some of it on
    const d = open(2), [a, b] = d.c.mobs
    Object.assign(b, step(a, d.s.facing, 1.0)); b.stun = 0
    const from = { x: b.x, z: b.z }
    d.c.hit(a, 1, 7, d.s.facing); a.stun = 99
    run(d, 0.4)
    assert.ok(dist(from, b) > 0.15 && b.hp === b.max, 'the body in the way is shoved, not hurt')
  }
  { // the killing blow: the body starts where the foe stood and slides the knock out
    const d = open(), from = { x: d.foe.x, z: d.foe.z }
    d.c.hit(d.foe, 9999, 7, d.s.facing)
    const body = d.c.bodies[0]
    assert.ok(dist(from, body) < 1e-9, 'no jump on the frame it dies')
    run(d, 1)
    assert.ok(Math.abs(dist(from, d.c.bodies[0]) - 0.84) < 0.03, `the corpse slides ${dist(from, d.c.bodies[0])}`)
  }
  { // three that are waiting spread round the hero and keep moving; a ready one still swings
    const d = open(3)
    d.c.mobs.forEach((m, k) => Object.assign(m, step(d.j, d.s.facing + (k - 1) * 0.12, 2.1 + k * 0.1), { timer: 99, index: k }))
    const bearing = () => d.c.mobs.map((m) => Math.atan2(m.x - d.j.x, m.z - d.j.z))
    const was = bearing(), turned = [0, 0, 0]
    for (let k = 0; k < 24; k++) { const a = bearing(); run(d, 0.25); bearing().forEach((b, i) => { turned[i] += Math.abs(delta(a[i], b)) }) }
    for (const a of d.c.mobs) for (const b of d.c.mobs) if (a !== b) assert.ok(dist(a, b) >= 1, `foes spread: ${dist(a, b)}`)
    assert.ok(turned.every((t) => t > 0.5) && was.length === 3, `each moves round the hero: ${turned}`)
    d.c.mobs[1].timer = 0
    const swings = d.c.mobs[1].swings
    run(d, 2.5)
    assert.ok(d.c.mobs[1].swings > swings, 'a ready foe still starts a swing')
  }
  { // the front kick opens a guard and fells a guarding raider, never a boss
    const kick = (boss) => {
      const d = open()
      Object.assign(d.foe, { name: 'Raider', boss, guard: 'thrust', reactT: 99, timer: 99 })
      Object.assign(d.foe, step(d.j, d.s.facing, 1.6))
      d.i.press.add('kick')
      for (let k = 0; k < 18; k++) d.s.update(1 / 60)
      return d
    }
    const a = kick(false)
    assert.ok(a.foe.hp < 1000 && a.foe.guard === null && a.foe.staggered > 1, 'kick: guard broken, raider down')
    a.foe.stun = a.foe.staggered = 0
    a.s.act = null; a.s.air = 0 // run() ends no act, and the stubbed floor leaves her in the air; either blocks a kick
    const hp = a.foe.hp
    run(a, 0.3)
    Object.assign(a.foe, step(a.j, a.s.facing, 1.4), { kx: 0, kz: 0 })
    a.i.press.add('kick')
    for (let k = 0; k < 18; k++) a.s.update(1 / 60)
    assert.ok(a.foe.hp < hp, 'kick: the second one lands')
    assert.ok(a.foe.staggered === 0 && a.foe.stun < 0.2, `kick: a second one soon after only rocks, stun ${a.foe.stun}`)
    const b = kick(true)
    assert.ok(b.foe.hp < 1000 && b.foe.staggered === 0 && b.foe.stun < 1, 'kick: a boss keeps its feet')
    // kicked again and again, nothing stays locked: inside the window, and on a boss always, a kick only rocks
    for (const [d, guard] of [[kick(false), null], [b, 'thrust']]) {
      d.s.act = null; d.s.air = 0
      Object.assign(d.foe, step(d.j, d.s.facing, 1.4), { kx: 0, kz: 0, stun: 0, staggered: 0, guard })
      const hp = d.foe.hp
      d.i.press.add('kick')
      for (let k = 0; k < 18; k++) d.s.update(1 / 60)
      assert.ok(d.foe.hp < hp && d.foe.stun < 0.2 && d.foe.staggered === 0, `kick: no stun-lock, stun ${d.foe.stun}`)
    }
  }
  { // a corsair hops out from under a big swing
    const d = open()
    Object.assign(d.foe, { name: 'Corsair', timer: 99, swings: 0, index: 0 })
    Object.assign(d.foe, step(d.j, d.s.facing, 2))
    d.c.strike = 1; d.c.bigStrike = true
    run(d, 0.3)
    assert.ok(d.foe.hopReady > d.s.time && dist(d.foe, d.j) > 2.6, `hop: ${dist(d.foe, d.j)}`)
  }
}
console.log('Foe weight checks passed: momentum at any frame rate, water and walls, bumps, corpses, spreading, the front kick, the hop.')
