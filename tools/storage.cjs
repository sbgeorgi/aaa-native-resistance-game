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
const { fresh, readSlot, validJourney, save, saveOrWarn, SAVE_WARNING, maxHp, has, expedition, key, keyV3 } = require('../src/game/journey.ts')
const { defaults, weapons } = require('../src/game/catalog.ts')
const { aggregateStats, BASE_BY_ID } = require('../src/game/items/index.ts')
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
console.log('Save validation, corruption recovery, expedition isolation and three legacy imports passed; v3 saves migrate to v4 with nothing lost.')
