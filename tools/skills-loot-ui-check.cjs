// Skills and loot UI (mockup A): loot filter, overflow chain, ground labels, prompts, and a server render of the new surfaces.
// Usage: node tools/skills-loot-ui-check.cjs
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), assert = require('node:assert/strict'), ts = require('typescript')
const ROOT = path.join(__dirname, '..')
const TS_OPTS = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }
for (const ext of ['.ts', '.tsx'])
  require.extensions[ext] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: TS_OPTS }).outputText, file)
require.extensions['.css'] = () => {}
const resolve = Module._resolveFilename
Module._resolveFilename = function (request, ...rest) {
  return resolve.call(this, request.startsWith('@/') ? path.join(ROOT, 'src', request.slice(2)) : request, ...rest)
}
const req = (rel) => require(path.join(ROOT, 'src', rel))
const { createElement: h } = require('react'), { renderToStaticMarkup: html } = require('react-dom/server')

const { fieldJourney } = req('game/field.ts'), { Simulation } = req('game/simulation.ts'), { validSettings } = req('game/journey.ts')
const { lootShows, keepsFromSalvage, stoneBlock, pickTip } = req('game/ui-rules.ts'), { defaults } = req('game/catalog.ts')
const I = req('game/items/index.ts'), { STASH_MAX } = req('game/items/migrate.ts')
const { CurrentsBoard } = req('ui/CurrentsBoard.tsx'), { WarCache } = req('ui/armory/WarCache.tsx')

const weapon = I.BASES.find((b) => b.slot === 'weapon' && b.reqLevel <= 1)
const item = (uid, rarity, more = {}) => ({ uid, baseId: weapon.id, ilvl: 10, rarity, affixes: [], ...more })
const wearer = { equipped: {}, level: 20 }

// the filter (spec 4.4)
for (const r of ['normal', 'magic', 'rare']) assert.ok(lootShows(undefined, item('a', r), wearer) && lootShows('All', item('a', r), wearer), r)
assert.ok(!lootShows('Smart', item('a', 'normal'), wearer), 'Smart hides normal from AL 6')
assert.ok(lootShows('Smart', item('a', 'normal', { ilvl: 5 }), wearer))
assert.ok(lootShows('Smart', item('a', 'magic'), wearer), 'an empty slot makes magic an upgrade')
assert.ok(!lootShows('Smart', item('a', 'magic'), { equipped: { weapon: item('w', 'rare', { ilvl: 60 }) }, level: 20 }))
assert.ok(lootShows('Smart', item('a', 'rare'), wearer))
assert.deepEqual(['rare', 'legendary', 'unique', 'set', 'ancestral'].map((r) => lootShows('Chase', item('a', r), wearer)), [false, true, true, true, true])
assert.ok(validSettings({ ...defaults }) && validSettings({ ...defaults, lootFilter: 'Smart' }) && !validSettings({ ...defaults, lootFilter: 'Junk' }))

// what overflow salvage never takes
assert.ok(!keepsFromSalvage(item('a', 'rare')))
for (const more of [{ fav: true }, { locked: true }, { aspect: { id: 'x', roll: 0.1 } }, { uniqueId: 'u' }])
  assert.ok(keepsFromSalvage(item('a', 'rare', more)), JSON.stringify(more))

// the Tide Path's sunstone order is unchanged
assert.equal(stoneBlock({ tidePath: [], flags: [] }, 0), '')
assert.equal(stoneBlock({ tidePath: [], flags: [] }, 1), 'Previous skill required')
assert.equal(stoneBlock({ tidePath: [], flags: [] }, 10), 'Find the Laughing Ray')
assert.equal(stoneBlock({ tidePath: [], flags: ['ship_caravel'] }, 14), '')

// prompts
const view = { hp: 100, maxHp: 100, food: false, shore: false, falling: false, glideKnown: false, busy: false }
assert.equal(pickTip({ ...view, etching: true }, [], () => 'I').id, 'bench')
assert.equal(pickTip({ ...view, spares: 8 }, [], () => 'I').id, 'salvage')
assert.equal(pickTip({ ...view, spares: 7 }, [], () => 'I'), null)

// pickup: bag, then vault, then tidestones; filtered drops stay
class TestInput {
  x = 0; z = 0; spin = 0; pitch = 0; wheel = 0; equip = -1; alt = false
  keys = new Set(); press = new Set(); release = new Set()
  holding() { return false } hit() { return false } lifted() { return false } up() {} reset() {} clean() {}
}
const input = new TestInput(), s = new Simulation(fieldJourney('duel', 'Balanced'), input, () => {}, 'duel'), j = s.j
s.combat.mobs = [] // pickup happens out of battle
assert.ok(!s.inBattle)
const lie = (it, dx = 1) => ({ item: it, x: j.x + dx, z: j.z, age: 0 })
const fill = (n, tag) => Array.from({ length: n }, (_, k) => item(tag + k, 'normal'))
j.settings = { ...j.settings, lootFilter: 'Chase' }
s.groundItems.push(lie(item('hidden', 'rare')))
s.pickUp(0)
assert.equal(s.groundItems.length, 1, 'a filtered drop is not picked up')
assert.equal(s.groundLabels().length, 0)
input.alt = true
assert.equal(s.groundLabels().length, 1, 'Alt shows what the filter hides')
input.alt = false
j.settings = { ...j.settings, lootFilter: undefined }
j.stash = fill(STASH_MAX, 'bag')
j.gearVault = []
s.pickUp(0)
assert.deepEqual([j.gearVault.map((x) => x.uid), s.groundItems.length, s.pickups.vault], [['hidden'], 0, 1], 'a full bag sends the drop to the vault')
j.gearVault = fill(I.GEAR_VAULT_MAX, 'v')
const stones = j.inventory.tidestone ?? 0
s.groundItems.push(lie(item('plain', 'rare')))
s.pickUp(0)
assert.deepEqual([j.stash.length, j.inventory.tidestone - stones, s.pickups.salvaged], [STASH_MAX, I.SALVAGE_TIDESTONES.rare, 1])
s.groundItems.push(lie(item('keep', 'rare', { fav: true })))
s.pickUp(0)
assert.deepEqual([s.groundItems.length, s.notice.title], [1, 'Bag and vault full'], 'a protected drop waits on the ground')
j.stash.pop()
s.takeDrop('keep')
assert.equal(s.groundItems.length, 0)
// "Take loot (N)" reaches past the walk-over radius and only what the filter shows
j.stash = []
j.settings = { ...j.settings, lootFilter: 'Chase' }
s.groundItems.push(lie(item('far', 'legendary'), 8), lie(item('low', 'rare'), 8), lie(item('gone', 'legendary'), 40))
assert.equal(s.lootNear.length, 1)
s.takeLoot()
assert.deepEqual(j.stash.map((x) => x.uid), ['far'])

// the new surfaces render
const hero = Object.assign(fieldJourney('duel', 'Balanced'), { level: 30, stones: 3, gold: 9999, cache: [item('c1', 'rare'), item('c2', 'legendary'), item('c3', 'unique')] })
const board = html(h(CurrentsBoard, { j: hero, game: { sim: { atCamp: false } }, done: () => {} }))
for (const text of ['The Tide', 'The Noon', 'The Squall', 'The Reef', 'path points', 'Rest beside a camp fire to respec', 'awakened'])
  assert.ok(board.includes(text) || text === 'Rest beside a camp fire to respec' && board.includes('Nothing to refund'), text)
const reveal = html(h(WarCache, { j: hero, done: () => {}, onClose: () => {} }))
assert.equal((reveal.match(/Keep in bag/g) || []).length, 3)
assert.ok(reveal.includes('tidestones') && reveal.includes('aria-modal="true"'))
console.log('Loot filter, overflow chain, ground labels, prompts and Currents/War Cache render checks passed.')
