const fs = require('node:fs'),
  ts = require('typescript'),
  assert = require('node:assert/strict')
require.extensions['.ts'] = (module, path) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    path,
  )
const { fresh, readSlot, validJourney, save, saveOrWarn, SAVE_WARNING, maxHp, has, expedition, selectSchool, flag, xp, key, keyV3 } = require('../src/game/journey.ts')
const { defaults, weapons } = require('../src/game/catalog.ts')
const { aggregateStats, BASE_BY_ID, rollItem } = require('../src/game/items/index.ts')
const { MISSION_TABLE, TIDE_TIERS, xpToNext } = require('../src/game/progression.ts')
const store = new Map()
global.localStorage = {
  getItem: (k) => store.get(k) || null,
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
  key: (i) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size
  },
}
assert.equal(readSlot(defaults).journey, null)
const j = fresh()
assert(save(j))
assert.deepEqual(readSlot(defaults).journey, j)
const roam = expedition(defaults, 4, true)
assert(!save(roam))
assert.deepEqual(readSlot(defaults).journey, j)
for (const invalid of [
  { level: -1 },
  { x: NaN },
  { y: NaN, flags: ['mystery'] },
  { ship: null },
  { hp: 8000 },
  { flags: ['sairo_dead'] },
  { flags: ['ibarra_dead', 'ibarra_ally'] },
  { settings: { binds: null } },
  { inventory: { untrusted: 999 } },
  { moored: { x: 0, z: 0, yaw: 0, type: 9 } },
  { fights: { camp: [2] } },
  { scars: [] },
  { scars: { 0: ['x'] } },
  { scars: { 0: [1.5] } },
  { scars: { 0: new Array(601).fill(1) } },
])
  assert(!validJourney({ ...j, ...invalid }))
// 0.16 adds optional moored/fights: a save written before them still loads
{
  const raw = JSON.parse(store.get(key)), body = raw.journey ?? raw
  delete body.moored
  delete body.fights
  delete body.scars // 0.16 R4: a save from before world damage has none and plays with none
  delete body.scarGrid
  store.set(key, JSON.stringify(raw))
  const back = readSlot(defaults).journey
  assert(back && validJourney(back) && back.moored === undefined && back.scars === undefined)
}
store.set(key, 'broken json')
const warning = readSlot(defaults)
assert(warning.error.length && warning.journey === null)
// 0.17 (SPEC2 §8.4 step 5): unparseable text is quarantined, not deleted
assert(Array.from(store.keys()).find((k) => k.includes(':quarantine:')))
assert.equal(store.get(key), 'broken json')
for (const old of ['araya.v1', 'tideborn:journey:1', 'tideborn:united:journey:2']) {
  store.clear()
  store.set(
    old,
    JSON.stringify({
      playtime: 300,
      defeated: old === 'araya.v1' ? [[0, 1, 2, 3, 4], [], []] : [6, 0, 0],
      shrines: [true, false, false],
    }),
  )
  const data = readSlot(defaults).journey
  assert(validJourney(data))
  assert.equal(data.playtimeMs, 300000)
  assert(has(data, 'court_aroa'))
  assert(has(data, 'aroa_free'))
  assert(store.has(old))
}
// Three failed loads in a row keep only the two newest corrupt copies (parseable but invalid: 0.17 repairs those, C1)
store.clear()
let clock = 1000
const realNow = Date.now
Date.now = () => ++clock
const bad = [0, 1, 2].map((n) => JSON.stringify({ ...j, flags: ['mystery_' + n] }))
for (const raw of bad) {
  store.set(key, raw)
  const got = readSlot(defaults)
  assert(got.journey && got.error.length && validJourney(got.journey), 'a parseable save is repaired, never null')
}
const kept = Array.from(store.keys()).filter((k) => k.includes(':corrupt:'))
assert.equal(kept.length, 2)
assert.deepEqual(kept.map((k) => store.get(k)).sort(), bad.slice(1).sort())
// Unparseable copies are quarantined, never pruned, and one text is stored once
for (const raw of ['broken 0', 'broken 1', 'broken 2', 'broken 2']) {
  store.set(key, raw)
  readSlot(defaults)
}
Date.now = realNow
const q = Array.from(store.keys()).filter((k) => k.includes(':quarantine:'))
assert.deepEqual(q.map((k) => store.get(k)).sort(), ['broken 0', 'broken 1', 'broken 2'])
// A vital above the current maximum is clamped on load instead of locking the player out
store.clear()
store.set(key, JSON.stringify({ ...j, hp: maxHp(j) + 40, spirit: 9999, stamina: 9999 }))
const clamped = readSlot(defaults)
assert(clamped.journey && clamped.error === '')
assert.equal(clamped.journey.hp, maxHp(j))
assert(validJourney(clamped.journey))
// A throwing setItem makes the save fail and the warning fires once; a roam journey stays silent
const realSet = global.localStorage.setItem
global.localStorage.setItem = () => {
  throw new Error('QuotaExceededError')
}
const warned = { done: false },
  said = []
assert.equal(saveOrWarn(j, warned, (m) => said.push(m)), false)
assert.equal(saveOrWarn(j, warned, (m) => said.push(m)), false)
assert.deepEqual(said, [SAVE_WARNING])
const quiet = []
assert.equal(saveOrWarn(roam, { done: false }, (m) => quiet.push(m)), false)
assert.equal(quiet.length, 0)
global.localStorage.setItem = realSet
assert.equal(saveOrWarn(j, { done: false }, () => assert.fail('no warning when saving works')), true)
// v3 -> v4 (SPEC2 §8): a 0.16 slot loads with nothing lost, Macana becomes the equipped base, and the first v4 save retires it
{
  store.clear()
  const v3 = { ...fresh(), schemaVersion: 3, weapon: 1, level: 1, xp: 77, gold: 345, inventory: { guava: 3, cord: 7, bread: 1 }, hold: { wood: 2 }, vault: { leaf: 5 } }
  for (const f of ['equipped', 'stash', 'pity', 'tide', 'gearVersion', 'quarantinedItems']) delete v3[f]
  const raw = JSON.stringify(v3)
  store.set(keyV3, raw)
  const got = readSlot(defaults)
  assert(got.journey && got.error === '', 'a v3 slot loads')
  const m = got.journey
  assert.equal(m.schemaVersion, 4)
  assert.equal(m.equipped.weapon.baseId, 'w_macana')
  assert.equal(m.weapon, 1)
  assert.deepEqual([m.inventory, m.hold, m.vault, m.gold, m.xp, m.level], [v3.inventory, v3.hold, v3.vault, 345, 77, 1])
  assert.deepEqual([m.stash, m.pity, m.tide.unlocked, m.quarantinedItems], [[], { elite: 0 }, false, []])
  const strike = weapons[BASE_BY_ID[m.equipped.weapon.baseId].weaponSchool].power * (1 + 0.075 * (m.level - 1)) * (1 + aggregateStats(m).stats.dmgInc / 100)
  assert.equal(strike, 42, 'Macana strike 42.0 at L1 after migration')
  assert(store.has(keyV3), 'the v3 slot stays until a v4 write succeeds')
  assert(save(m))
  assert(!store.has(keyV3) && store.get(keyV3 + ':backup') === raw, 'the v4 save retires v3 to :backup')
  assert.deepEqual(readSlot(defaults).journey, m, 'v4 round-trip')
  // a finished 0.16 campaign opens the Tide ladder
  store.clear()
  store.set(keyV3, JSON.stringify({ ...v3, mission: 35, beat: 0, done: 0 }))
  const done = readSlot(defaults).journey
  assert(done && done.tide.unlocked && has(done, 'campaign_complete'))
  // corrupt but parseable: an unknown stock id and an unknown item are quarantined; known counts, gold and xp survive
  store.clear()
  const junk = { uid: 'x1', baseId: 'w_gavel_from_the_future', ilvl: 5, rarity: 'rare', affixes: [] }
  store.set(keyV3, JSON.stringify({ ...v3, inventory: { ...v3.inventory, untrusted: 999 } }))
  const c = readSlot(defaults)
  assert(c.journey && c.error === '' && validJourney(c.journey))
  assert.deepEqual([c.journey.inventory, c.journey.gold, c.journey.xp], [v3.inventory, 345, 77])
  assert.deepEqual(c.journey.quarantinedItems.map((x) => x.raw), [{ id: 'untrusted', n: 999 }])
  store.set(key, JSON.stringify({ ...c.journey, stash: [junk] }))
  const d = readSlot(defaults).journey
  assert(d && d.stash.length === 0 && d.quarantinedItems.some((x) => x.raw.baseId === junk.baseId), 'unknown item is quarantined with its raw JSON')
  // still invalid after sanitising (an unknown flag): repaired, other flags, counts, gold and xp kept, raw copy kept
  store.clear()
  const broken = JSON.stringify({ ...v3, flags: ['p_drowned', 'mystery', 'court_aroa'] })
  store.set(keyV3, broken)
  const r = readSlot(defaults)
  assert(r.journey && r.error.length && validJourney(r.journey))
  assert.deepEqual([r.journey.flags, r.journey.inventory, r.journey.gold, r.journey.xp], [['p_drowned', 'court_aroa'], v3.inventory, 345, 77])
  assert(Array.from(store.values()).includes(broken), 'the raw save is preserved')
  // the strict rule still refuses an unknown stock id and an invalid item when validating directly
  assert(!validJourney({ ...v3, inventory: { untrusted: 1 } }))
  assert(!validJourney({ ...fresh(), stash: [junk] }))
  assert(!validJourney({ ...fresh(), level: 61 }) && validJourney({ ...fresh(), level: 60 }))
}
// #15, #14: a v3 save below the 0.17 level at its mission is raised to it; a 0.16 level-30 bank stays below the next level
{
  store.clear()
  const v3 = { ...fresh(), schemaVersion: 3, mission: 20, level: 3, xp: 50 }
  for (const f of ['equipped', 'stash', 'pity', 'tide', 'gearVersion', 'quarantinedItems']) delete v3[f]
  store.set(keyV3, JSON.stringify(v3))
  const low = readSlot(defaults).journey
  assert(low && low.level === MISSION_TABLE[20].lv && low.xp === 0, 'v3 level floor at its mission')
  store.set(keyV3, JSON.stringify({ ...v3, mission: 35, level: 30, xp: 99999 }))
  const cap = readSlot(defaults).journey
  assert(cap && cap.level === 30 && cap.xp === xpToNext(30) - 1, 'v3 level-30 bank clamped below xpToNext(30)')
}
// #10: a dropped normal weapon is stashed on a school change; only the granted starter is discarded
{
  const j = fresh(), drop = { uid: 'drop-w', baseId: 'w_macana', ilvl: 60, rarity: 'normal', affixes: [] }
  j.equipped = { weapon: drop }
  assert(selectSchool(j, 0) && j.stash.some((it) => it.uid === 'drop-w'), 'dropped weapon kept')
  assert(selectSchool(j, 1) && j.equipped.weapon.uid === 'drop-w' && !j.stash.some((it) => it.uid.startsWith('start-w')), 'starter discarded')
}
// #1/#9/#13/#7: a Tide trial won after the campaign opens the next tier, and the save keeps the loot
{
  store.clear()
  const { Simulation } = require('../src/game/simulation.ts')
  const input = { x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} }
  const camp = fresh()
  Object.assign(camp, { mission: 35, beat: 0, done: 0, level: 26 })
  flag(camp, 'campaign_complete')
  camp.tide = { unlocked: true, tier: 1, depth: 0 }
  camp.inventory.tidestone = 3
  assert(save(camp))
  const run = camp
  const sim = new Simulation(run, input, () => {})
  sim.paused = false
  assert(sim.startTrial(), 'trial starts on the Rising tide')
  for (const m of sim.combat.mobs) m.hp = 0
  sim.combat.update(0.016)
  assert(has(run, 'tide_trial_rising') && run.tide.depth === 1, 'trial win sets the flag and one depth')
  let seed = 7
  const item = rollItem({ ilvl: 32, slot: 'chest', kind: 'boss', magicFind: 0, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647) })
  // born -9: it has lain long enough to be walked over
  sim.groundItems.push({ item, x: run.x, z: run.z, age: 0, born: -9 })
  sim.pickUp(0)
  run.inventory.tidestone = 5
  xp(run, 4000)
  assert(run.stash.some((it) => it.uid === item.uid), 'loot picked up')
  assert(sim.store(), 'store() saves the one journey')
  const back = readSlot(defaults).journey
  assert(back && validJourney(back), 'the saved journey is valid')
  assert(has(back, TIDE_TIERS[2].unlockFlag), 'Storm tier enabled after reload')
  assert(back.stash.some((it) => it.uid === item.uid), 'the loot is in the stash')
  assert.deepEqual([back.level, back.xp, back.tide.depth, back.inventory.tidestone], [run.level, run.xp, 1, 5])
  assert(back.level > 26 && back.mission === 35, 'level kept, story untouched')
  xp(run, 4000)
  run.inventory.tidestone = 9
  run.roam = true
  assert.equal(sim.store(), false, 'a lab journey never saves itself')
  run.roam = false
  assert.equal(readSlot(defaults).journey.inventory.tidestone, 5, 'and leaves the save alone')
  assert(sim.store())
  const again = readSlot(defaults).journey
  assert.deepEqual([again.level, again.xp, again.inventory.tidestone, again.mission], [run.level, run.xp, 9, 35], 'autosave and pagehide keep it all')
}
// 0.26 ground loot: picked up mid-fight, rings by rarity, legendary and better stay, a full bag says so, the filter; found hamlets
{
  store.clear()
  const { Simulation, GROUND_TTL_S } = require('../src/game/simulation.ts')
  const { sound } = require('../src/game/sound.ts')
  const { STASH_MAX } = require('../src/game/items/migrate.ts')
  const input = { x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), press: new Set(), release: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} }
  const run = fresh(), sim = new Simulation(run, input, () => {}), heard = [], said = [], play = sound.play
  sound.play = (cue) => heard.push(cue)
  sim.paused = false
  let uid = 0
  const lie = (rarity, far = 0, age = 0) => ({ item: { uid: 'g' + uid++, baseId: 'r_brass', ilvl: 1, rarity, affixes: [] }, x: run.x + far, z: run.z, age, born: -9 })
  sim.combat.mobs.push({ hp: 1 })
  Object.defineProperty(sim, 'inBattle', { value: true, configurable: true })
  sim.groundItems.push(lie('normal', 50, 5), lie('rare'))
  sim.pickUp(10)
  assert.deepEqual([run.stash.length, sim.groundItems.length, sim.groundItems[0].age], [1, 1, 5], 'picked up mid-fight, nothing ages in battle')
  assert.deepEqual(heard, ['drop-rare', 'pickup'], 'the best new drop rings, then the pickup clink')
  assert.equal(sim.life.feed.at(-1).color.length > 0, true, 'and the loot feed has it')
  delete sim.inBattle
  sim.combat.mobs.length = 0
  sim.groundItems.length = 0
  heard.length = 0
  sim.groundItems.push(lie('legendary', 50), lie('set', 50), ...Array.from({ length: 45 }, () => lie('normal', 50)))
  sim.pickUp(0)
  assert.equal(sim.groundItems.length, 40, 'the ground holds 40')
  assert.deepEqual(heard, ['drop-legend'])
  sim.pickUp(GROUND_TTL_S * 3)
  assert.deepEqual(sim.groundItems.map((g) => g.item.rarity), ['legendary', 'set'], 'legendary and better never expire')
  sim.groundItems.push(...Array.from({ length: 45 }, () => lie('unique', 50)), lie('magic', 50))
  sim.pickUp(0)
  assert.equal(sim.groundItems.length, 47, 'nor are they pushed out: only the magic one goes')

  run.stash.length = 0
  run.stash.push(...Array.from({ length: STASH_MAX }, () => lie('normal').item))
  sim.groundItems.length = 0
  sim.groundItems.push(lie('rare'))
  sim.brief = (t) => said.push(t)
  for (sim.time = 100; sim.time < 112; sim.time++) sim.pickUp(GROUND_TTL_S)
  assert.deepEqual([said, sim.groundItems.length, sim.groundItems[0].age], [['Bag full', 'Bag full'], 1, 0], 'said every 6 s, nothing ages')

  run.stash.length = 0
  sim.groundItems.length = 0
  run.lootFilter = 'rare'
  heard.length = 0
  sim.groundItems.push(lie('normal'), lie('magic'))
  sim.pickUp(0)
  assert.deepEqual([run.stash.length, heard], [0, []], 'filtered drops lie silent')
  sim.groundItems.push(lie('unique'), lie('set'))
  sim.pickUp(0)
  sim.pickUp(0)
  assert.deepEqual(run.stash.map((it) => it.rarity), ['unique', 'set'], 'uniques and sets are never filtered')
  sound.play = play
  delete sim.brief

  const { wildSites } = require('../src/game/wilds.ts')
  const home = wildSites(0).find((w) => w.kind === 'hamlet'), camp = wildSites(0).find((w) => w.kind === 'camp')
  assert.equal(sim.travelTo(home.id), false, 'not before it is found')
  run.found.push(home.id, camp.id)
  assert.equal(sim.travelTo(camp.id), false, 'only a hamlet')
  Object.defineProperty(sim, 'inBattle', { value: true, configurable: true })
  assert.equal(sim.travelTo(home.id), false, 'not in a fight')
  delete sim.inBattle
  assert.equal(sim.travelTo(home.id), true)
  assert(Math.hypot(run.x - home.x, run.z - home.z) < 9 && run.home === 0, 'you arrive within reach of Rest')
}
console.log('Save validation, corruption recovery, expedition isolation and three legacy imports passed; v3 saves migrate to v4 with nothing lost; Tide trial progress, expedition loot and level settle into the campaign save.')
