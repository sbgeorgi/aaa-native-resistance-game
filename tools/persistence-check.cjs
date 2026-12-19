// Permanence (0.16): loot stays taken across rests, ids survive new POIs, won or claimed ships stay gone, a lesser hull never replaces yours.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, p)
const { fieldJourney } = require('../src/game/field.ts')
const { Simulation } = require('../src/game/simulation.ts')
const { markers, addPOI } = require('../src/game/places.ts')
const { flag, has, validJourney, fresh } = require('../src/game/journey.ts')
const input = { x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} }
const mk = (j) => { const s = new Simulation(j, input, () => {}, 'duel'); s.paused = false; return s }
const j = fieldJourney('duel', 'Balanced'), s = mk(j)
const loot = markers.filter((o) => o.kind === 'loot')
assert(loot.length > 100 && new Set(markers.map((o) => o.id)).size === markers.length, 'marker ids are unique')
j.spent.push(loot[0].id)
s.rest(12)
assert.deepEqual(j.spent, [loot[0].id], 'rest() keeps spent')
const before = loot.slice(1, 6).map((o) => o.id)
addPOI({ x: 3.2, z: 4.9 }, 0, 'fire', 'Extra', 0)
assert.deepEqual(markers.filter((o) => o.kind === 'loot').slice(1, 6).map((o) => o.id), before, 'a new POI keeps other loot ids')
j.spent.push('loot_0_stale_id')
assert.deepEqual(mk(j).j.spent, [loot[0].id], 'unknown spent ids are dropped on load')
const w = fieldJourney('duel', 'Balanced')
flag(w, 'bounty_22')
const t = mk(w).traffic
t.update(w, 0, 1)
assert(!t.vessels.some((v) => v.index === 2) && t.vessels.some((v) => v.index === 0), 'a won bounty ship is not offered again')
const c = fieldJourney('duel', 'Balanced'), cs = mk(c)
c.ship.type = 4; c.ship.crew = 2
const canoe = { x: 0, z: 0, yaw: 0, type: 0, index: 3, speed: 0, friendly: true }
cs.claimShip(canoe); cs.claimShip(canoe)
assert.equal(c.ship.crew, 3, 'claiming twice gives crew once')
assert.equal(c.ship.type, 4, 'a canoe never replaces the Free Tide')
const v = fresh(); flag(v, 'claimed_3') // field journeys are trial-only and never pass validJourney
assert(has(c, 'claimed_3') && validJourney(v), 'claimed flag is saved and valid')
const r = fieldJourney('duel', 'Balanced'); flag(r, 'claimed_3')
const rt = mk(r).traffic; rt.update(r, 0, 1)
assert(!rt.vessels.some((v) => v.index === 3), 'claimed ship stays gone after reload')
console.log('Loot stays taken, ids are coordinate-based, sea victories and claims persist, crew joins once, hull never downgrades.')

// R3: a ship you leave at sea stays; a fight you walk away from remembers its foes; ranged shots take time to arrive
const { place, bare, angle } = require('../src/game/world.ts')
{
  const j = fieldJourney('duel', 'Balanced'), s = mk(j), sea = place(0, 0, -60); s.combat.mobs.length = 0
  s.board(4, sea, 1.2); s.dockTimer = 0; s.leave()
  assert(j.aboard === -1 && j.moored && j.moored.type === 4 && Math.abs(j.moored.yaw - 1.2) < 1e-9, 'leave() at sea sets j.moored')
  const v = fresh(); v.moored = { ...j.moored }; assert(validJourney(v), 'moored is a valid save field')
  assert(!validJourney({ ...v, moored: { x: NaN, z: 0, yaw: 0, type: 1 } }), 'bad moored is refused')
  delete v.moored; delete v.fights; assert(validJourney(v), 'old saves without moored or fights load')
  assert.deepEqual(mk(j).j.moored, j.moored, 'a new Simulation keeps it')
  j.x = sea.x + 5; j.z = sea.z; s.dockTimer = 0; s.seek(0)
  assert(/^Board/.test(s.prompt?.label ?? ''), 'Board is offered within 8 m')
  j.x = sea.x + 40; s.seek(0)
  assert(j.moored && !/^Board/.test(s.prompt?.label ?? ''), 'swim 40 m away: the ship is still there')
  s.combat.safe = 0; s.board(4, sea, 0); s.combat.damage(1e6)
  assert(s.wrecks.length === 1 && j.moored === null && j.aboard === -1, 'hull loss leaves a wreck and nothing moored')
  s.rest(12); assert(j.hull > 0)
  const d = fieldJourney('duel', 'Balanced'), t = mk(d); t.board(0, place(0, 0, -18), 0); t.dockTimer = 0; t.leave()
  assert.equal(d.moored, null, 'a ship left at the pier is not moored at sea')
  // the pier deck is solid: a launch whose beam would touch it bounces
  const l = fieldJourney('duel', 'Balanced'), u = mk(l), at = place(0, 3, -15)
  u.board(3, at, Math.PI); u.dockTimer = 0; u.sailSpeed = 8; u.update(0.1)
  assert(bare({ x: at.x - 1.3, z: at.z + 0.7 }) < -0.12 && u.sailSpeed < 0, 'driving into the pier flips the sign of sailSpeed')
}
{
  const mkDuel = () => { const s = mk(fieldJourney('duel', 'Balanced')); s.combat.mobs.length = 0; return s }
  const s = mkDuel(), c = s.combat, j = s.j, seen = []
  s.emit = (e) => seen.push(e)
  c.start('Marksman', 1, step0(j, 11), 'optional')
  const foe = c.mobs[0]; foe.range = 20; foe.wind = 0.001; foe.intent = angle(foe, j); foe.timer = 99; foe.stun = 0; c.safe = 0
  const hp = j.hp; s.update(0.016)
  assert.equal(j.hp, hp, 'a ranged shot does not hurt on the frame it fires')
  const shot = seen.find((e) => e.kind === 'shot')
  assert(shot && Math.abs(shot.span - 11 / 22) < 0.1, 'the shot is drawn for d/22 s')
  for (let n = 0; n < 40; n++) s.update(0.016)
  assert(j.hp < hp, 'damage lands after the flight')
  const s2 = mkDuel(), f2 = (s2.combat.start('Marksman', 1, step0(s2.j, 11), 'optional'), s2.combat.mobs[0])
  f2.range = 20; f2.wind = 0.001; f2.intent = angle(f2, s2.j); f2.timer = 99; f2.stun = 0; s2.combat.safe = 0
  const hp2 = s2.j.hp; s2.update(0.016); s2.combat.dodge = 5
  for (let n = 0; n < 40; n++) s2.update(0.016)
  assert.equal(s2.j.hp, hp2, 'a dodge during the flight avoids it')
}
{
  const s = new Simulation(fieldJourney('gauntlet', 'Balanced'), new (class { x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1; keys = new Set(); press = new Set(); release = new Set(); holding() { return false } hit() { return false } lifted() { return false } up() {} reset() {} clean() {} })(), () => {}, 'gauntlet')
  s.paused = false
  const c = s.combat, j = s.j, name = c.mobs[0].name, n = c.mobs.length
  c.hit(c.mobs[0], 1e6, 2, 0); const xp = j.xp, gold = j.gold
  c.hit(c.mobs[1], c.mobs[1].max * 0.5, 0, 0)
  j.x += 90; s.update(0.1)
  assert.equal(c.mobs.length, 0, 'walking away ends the encounter')
  j.x -= 90; c.start(name, n, { x: j.x, z: j.z - 5.4 }, 'optional')
  assert.equal(c.live.length, n - 1, 'the dead foe stays dead')
  assert(Math.abs(c.mobs[1].hp / c.mobs[1].max - 0.5) < 0.02, 'the survivor keeps its hp')
  assert(j.xp === xp && j.gold === gold, 'no kill is paid twice')
  c.mobs.length = 0; c.start('Raider', n, { x: j.x, z: j.z - 5.4 }, 'optional')
  assert.equal(c.live.length, n, 'another foe group in the same beat does not inherit that record')
}
console.log('Ships stay where you leave them, wrecks lie, the pier is solid, fights remember their foes, ranged shots arrive late.')
// R5: a defeat is seen. deaths++ is immediate, the hero falls for 0.9 s (input locked, damage ignored), then restore, warp and the card follow as before
{
  const { campaign } = require('../src/game/missions.ts')
  const { maxHp, maxStamina, returnPoint } = require('../src/game/journey.ts')
  const mkDeath = (diff) => {
    const s = mk(fresh()), seen = []
    s.j.settings.difficulty = diff; s.combat.mobs.length = 0; s.open = (p) => seen.push(p.type)
    return { s, seen, j: s.j, id: campaign[s.j.mission].id }
  }
  for (const diff of ['Balanced', 'Story']) {
    const { s, seen, j, id } = mkDeath(diff), before = { x: j.x, z: j.z }, n0 = j.missionTimes[id].deaths, back = returnPoint(j)
    j.hp = 3; s.combat.safe = 0; s.combat.damage(1e6)
    assert.equal(j.missionTimes[id].deaths, n0 + 1, diff + ': deaths++ is immediate')
    assert(s.dying > 0 && seen.length === 0 && j.hp === 0 && j.x === before.x && j.z === before.z, diff + ': the hero is still where it fell, no card yet')
    j.hp = 50; s.combat.safe = 0; s.combat.damage(30)
    assert.equal(j.hp, 50, diff + ': damage during the fall is ignored'); j.hp = 0
    for (let k = 0; k < 8; k++) s.update(0.1)
    assert(s.dying > 0 && seen.length === 0, diff + ': 0.8 s in, still falling')
    assert(s.combat.flash === 0, diff + ': the hit flash fades during the fall')
    s.combat.damage(1e6); assert.equal(j.missionTimes[id].deaths, n0 + 1, diff + ': a second blow is not a second death')
    for (let k = 0; k < 3; k++) s.update(0.1)
    assert.deepEqual(seen, ['defeat'], diff + ': the defeat card opens once, after 0.9 s')
    assert(s.dying === 0 && j.hp === maxHp(j) && j.stamina === maxStamina(j) && j.aboard === -1 && j.missionTimes[id].deaths === n0 + 1, diff + ': restore and deaths as before')
    assert(Math.hypot(j.x - back.x, j.z - back.z) < 1e-9 && s.defeat, diff + ': warped to the return point with the defeat record')
  }
  const { s, seen, j } = mkDeath('Balanced')
  j.hp = 1; s.combat.safe = 0; s.combat.damage(9); s.store()
  assert(s.dying === 0 && seen[0] === 'defeat' && j.hp > 1, 'a save or close during the fall settles the defeat first')
  const h = fieldJourney('duel', 'Balanced'), hs = mk(h)
  hs.combat.mobs.length = 0; hs.board(4, place(0, 0, -60), 0); hs.combat.safe = 0; hs.combat.damage(1e6)
  assert(hs.dying === 0 && h.aboard === -1, 'hull loss keeps its own flow: no fall')
}
console.log('A defeat counts at once, the hero falls for 0.9 s, ignores blows, then the card and warp come as before; hull loss is untouched.')
function step0(j, d) { return { x: j.x, z: j.z - d } }
