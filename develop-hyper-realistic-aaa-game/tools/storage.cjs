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
const { fresh, readSlot, validJourney, save, has, expedition, key } = require('../src/game/journey.ts')
const { defaults } = require('../src/game/catalog.ts')
const store = new Map()
global.localStorage = { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v) }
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
])
  assert(!validJourney({ ...j, ...invalid }))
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
console.log('Save validation, corruption recovery, expedition isolation and three legacy imports passed.')
