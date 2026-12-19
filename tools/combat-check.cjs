// Directional melee checks (0.12.0) driven through the real duel simulation, without WebGL.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) => module._compile(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, path)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { angle, step } = require('../src/game/world.ts')
const { REAR_MULT } = require('../src/game/combat.ts')
const { coverage, matchCombo, COMBOS, pickZone, brainOf } = require('../src/game/zones.ts')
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
  return { s, i, c, j: s.j, foe }
}
// Damage done by one committed Macana strike at a foe 2 m ahead
function strike({ guardZ = null, hist = [], counter = 0, staggered = 0, zone = 'top', back = false, ranged = false } = {}) {
  const { c, j, foe } = duel()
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
