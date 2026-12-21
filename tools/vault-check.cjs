// Mockup A inventory and stash helpers (src/ui/armory/vault-grid.ts): footprints, empty-well count, highlight search, vault tabs.
const fs = require('node:fs'), ts = require('typescript'), assert = require('node:assert/strict')
require.extensions['.ts'] = (module, p) => module._compile(ts.transpileModule(fs.readFileSync(p, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, p)
const { footprint, cells, emptyCells, matchQuery, tabSlice, tabCap, VAULT_TABS } = require('../src/ui/armory/vault-grid.ts')

assert.deepEqual(footprint('weapon'), { w: 1, h: 3 })
assert.deepEqual(footprint('weapon', 'w_pedernal'), { w: 1, h: 2 }, 'a family can be shorter than its slot')
assert.deepEqual(footprint('offhand', 'off_totem'), { w: 1, h: 2 })
assert.deepEqual(footprint('offhand', 'off_shield'), { w: 2, h: 2 })
assert.equal(cells(footprint('chest')), 6)
assert.equal(cells(footprint('ring1')) + cells(footprint('ring2')) + cells(footprint('amulet')), 3)
assert.deepEqual(footprint('mystery'), { w: 1, h: 1 }, 'an unknown slot is one well')

assert.equal((emptyCells(0, 10, 6) + 0) % 10, 0, 'empty wells fill whole rows')
assert.equal(emptyCells(57, 10, 6), 13, 'one spare row past the last used row: 7 rows = 70 wells, 57 used')
assert(emptyCells(12, 10, 6) + 12 === 60, 'never fewer than minRows')

assert(matchQuery('Sunfire Macana Rare Crit chance', 'macana'))
assert(matchQuery('Sunfire Macana Rare Crit chance', 'RARE crit'), 'words match in any order, any case')
assert(!matchQuery('Sunfire Macana', 'macana bow'), 'every word must match')
assert(matchQuery('anything', ''), 'an empty query matches everything (the caller treats it as no search)')

const list = Array.from({ length: 120 }, (_, i) => i)
assert.equal(VAULT_TABS.length, 4)
assert.equal(tabCap(120), 30)
assert.deepEqual(tabSlice(list, 1, 120), list.slice(30, 60))
assert.equal(tabSlice(list.slice(0, 40), 2, 120).length, 0, 'a tab past the end is empty')
assert.equal(tabSlice(list.slice(0, 40), 1, 120).length, 10)
console.log('Vault footprints, empty wells, highlight search and vault tabs checks passed.')
