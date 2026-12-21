// Armory 2 vendor and forge UI: craft-tab pricing (probe), luck meters, War Cache odds, and a server render of every new surface.
// Usage: node tools/vendor-forge-ui-check.cjs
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

const I = req('game/items/index.ts'), { fresh } = req('game/journey.ts')
const { probe, OpsTabs } = req('ui/armory/ForgeOps.tsx')
const { luckRows, luckOpen, LuckBar } = req('ui/armory/LuckBar.tsx')
const { cacheOdds, Trader } = req('ui/armory/Trader.tsx')

const base = I.BASES.find((b) => b.slot === 'amulet')
const j = Object.assign(fresh(), { level: 60, gold: 100000, inventory: { orb_alchemy: 1, orb_chaos: 2, essence: 9, sigil_shard: 9, tidestone: 9, ember_shard: 2 } })
j.stash = [{ uid: 'a', baseId: base.id, ilvl: 62, rarity: 'normal', affixes: [] }]
const item = () => j.stash[0]

// a probe prices and refuses without touching the journey
const before = structuredClone(j)
const alch = probe(j, (x) => I.applyOrb(x, 'a', 'orb_alchemy'))
assert.equal(alch.why, undefined, alch.why)
assert.deepEqual(alch.cost.mats, { orb_alchemy: 1 })
assert(probe(j, (x) => I.applyOrb(x, 'a', 'orb_exalt')).why, 'exalt refuses a normal item')
assert(probe(j, (x) => I.brandItem(x, 'a')).why, 'brand refuses a normal item')
assert.deepEqual(j, before, 'probe changed the journey')
// the shown price is the price the real operation takes
assert.equal(I.applyOrb(j, 'a', 'orb_alchemy').ok, true)
assert.equal(before.gold - j.gold, alch.cost.gold)
const family = item().affixes[0].family
for (const [name, op] of [
  ['polish', (x) => I.polishAffix(x, 'a', family)],
  ['seal', (x) => I.sealAffix(x, 'a', family)],
  ['enchant', (x) => I.enchantReveal(x, 'a', item().affixes[1].family)], // the sealed one refuses
]) {
  const shown = probe(j, op),
    gold = j.gold,
    inv = { ...j.inventory }
  assert.equal(shown.why, undefined, `${name}: ${shown.why}`)
  assert.equal(op(j).ok, true, name)
  assert.equal(gold - j.gold, shown.cost.gold, `${name} gold`)
  for (const [m, n] of Object.entries(shown.cost.mats)) assert.equal(inv[m] - j.inventory[m], n, `${name} ${m}`)
}
assert(item().cx.pend, 'enchant leaves an open offer')

// every craft tab renders, with the open offer and after it closes
const ctx = () => ({ j, item: item(), at: 'amulet', worn: false, run: () => true, fresh: item, setFlash() {}, flash: null })
const tab = (t) => html(h(OpsTabs, { c: ctx(), tab: t }))
assert(tab('hone').includes('Keep the old one'), 'a pending offer is restored')
assert.equal(I.enchantPick(j, 'a', 'keep').ok, true)
assert(tab('hone').includes('Polish') && tab('orbs').includes('Riptide') && tab('brand').includes('Brand this piece'))

// luck: legendary counts from the start, the two deep ladders are locked until their areas
const rows = luckRows({ elite: 3, legendary: 1 }, 1)
assert.equal(rows.find((r) => r.key === 'legendary').n, 1)
assert(rows.find((r) => r.key === 'ancestral').lock && rows.find((r) => r.key === 'mythic').lock)
assert.equal(typeof luckOpen(j), 'boolean')
assert(html(h(LuckBar, { j })).length > 0)

// War Cache odds add up to the whole
for (const level of [1, 30, 60]) assert(Math.abs(cacheOdds(level).reduce((s, [, p]) => s + p, 0) - 100) < 0.5, `odds at ${level}`)

assert(html(h(Trader, { j, done() {} })).includes('War Cache'))
// the stat sheet names the Awakenings and greys the beaten multiplier; a Mythic, branded piece reads as one
const { StatSheet } = req('ui/armory/StatSheet.tsx'), { ItemTooltipCard } = req('ui/armory/ItemTooltipCard.tsx')
const sheet = html(h(StatSheet, { j, onChange() {}, onClose() {} }))
for (const word of ['Ironwood Frame', 'Damage multipliers', 'of \u00d73 cap']) assert(sheet.includes(word), word)
const mythic = I.UNIQUES.find((u) => u.mythic)
const piece = { uid: 'm', baseId: mythic.baseId, uniqueId: mythic.id, ilvl: 70, rarity: 'unique', affixes: [], brand: 'ash', fav: true }
const card = html(h(ItemTooltipCard, { item: piece, j }))
for (const word of ['Mythic Power', 'Ember Brand', 'Favorite']) assert(card.includes(word), word)

// a brand ends the crafting in the engine too, not only on the bench (spec 5.2)
j.stash = [{ uid: 'b', baseId: base.id, ilvl: 62, rarity: 'legendary', affixes: [], aspect: { id: Object.keys(I.ASPECT_BY_ID)[0], roll: 0.5 }, mw: { rank: 1, crits: [] }, brand: 'ash' }]
for (const op of ['addSocket', 'extractAspect', 'imprintAspect', 'temperItem', 'masterwork', 'resetMasterwork'])
  assert.equal(I[op](j, 'b', 'x', () => 0).reason, 'a branded item cannot be crafted', op)
console.log('vendor-forge-ui-check: ok')
