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
const { fresh, readSlot, validJourney, save, saveOrWarn, SAVE_WARNING, maxHp, has, expedition, key } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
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
assert(Array.from(store.keys()).find((k) => k.includes(':corrupt:')))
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
// Three failed loads in a row keep only the two newest unreadable copies
store.clear()
let clock = 1000
const realNow = Date.now
Date.now = () => ++clock
for (let n = 0; n < 3; n++) {
  store.set(key, 'broken ' + n)
  readSlot(defaults)
}
Date.now = realNow
const kept = Array.from(store.keys()).filter((k) => k.includes(':corrupt:'))
assert.equal(kept.length, 2)
assert.deepEqual(kept.map((k) => store.get(k)).sort(), ['broken 1', 'broken 2'])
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
console.log('Save validation, corruption recovery, expedition isolation and three legacy imports passed.')
