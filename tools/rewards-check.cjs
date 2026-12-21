// 0.24 wave 3: War Caches, the trader, the loot filter, first drops, boss chases, Mythics, rolled uniques and the brand guard
// (items/rewards.ts and the item rules around it). Run: node tools/rewards-check.cjs
'use strict'
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
require.extensions['.ts'] = (m, f) =>
  m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, f)
const I = require('../src/game/items/index.ts'), J = require('../src/game/journey.ts'), { defaults } = require('../src/game/catalog.ts')
const { rarityWeights } = require('../src/game/progression.ts'), D = require('../src/game/items/data.ts'), G = require('../src/game/items/generate.ts')
let pass = 0, fail = 0
const check = (name, fn) => {
  try { fn(); pass++; console.log(`ok ${name}`) } catch (e) { fail++; console.log(`FAIL ${name}: ${String(e.stack).split('\n').slice(0, 7).join(' | ')}`) }
}
const rng = (n) => I.mulberry32(I.hash32(String(n)))
const fresh = (over = {}) => Object.assign(J.fresh(structuredClone(defaults)), over)
const slotOf = (it) => D.BASE_BY_ID[it.baseId].slot
const RARE_UP = ['rare', 'legendary', 'set', 'unique', 'ancestral']
const zero = { might: 0, grace: 0, lore: 0, resolve: 0 }
const legal = (it) => { const r = G.validateItem(it); assert.ok(r.ok, `${it.baseId} ${it.rarity}: ${r.reason ?? ''}`) }

check('rolled uniques: every ranged modifier has a roll, the item is legal and the roll moves the stat', () => {
  let seen = 0
  for (let n = 0; n < 6000; n++) {
    const it = G.rollItem({ ilvl: 70, slot: I.SLOTS[n % 10], kind: 'boss', magicFind: 0, rng: rng(`u${n}`), band: 'E3', al: 67, forceRarity: 'unique' })
    if (!it) continue
    legal(it)
    assert.equal(it.uRolls?.length ?? 0, G.rangedMods(D.UNIQUE_BY_ID[it.uniqueId]).length, it.uniqueId)
    seen++
  }
  assert.ok(seen > 4000, `${seen}`)
  const at = (r) => I.computeStats({ weapon: { uid: 'x', baseId: 'w_macana', ilvl: 60, rarity: 'unique', uniqueId: 'undertow_blade', affixes: [], uRolls: [r] } }, zero, 1).stats.dmgInc
  assert.ok(Math.abs(at(1) - at(0) - 4) < 1e-6, `8 to 12: ${at(0)} ${at(1)}`)
})
check('Mythics fall only from a boss in band E3 at item level 60 and up; the Abyssal boss drops them three times as often', () => {
  const count = (o, n) => {
    let k = 0
    for (let i = 0; i < n; i++) { const it = G.rollItem({ slot: I.SLOTS[i % 10], magicFind: 0, rng: rng(`m${i}`), ...o }); if (it && I.isMythic(it)) k++ }
    return k
  }
  assert.equal(count({ ilvl: 73, kind: 'elite', band: 'E3', al: 70 }, 20000), 0)
  assert.equal(count({ ilvl: 59, kind: 'boss', band: 'E3', al: 56 }, 20000), 0)
  assert.equal(count({ ilvl: 63, kind: 'boss', band: 'E2', al: 55 }, 20000), 0)
  assert.ok(rarityWeights('boss', 0, 73, 'E3').mythic > 0)
  const plain = count({ ilvl: 73, kind: 'boss', band: 'E3', al: 70 }, 60000), chase = count({ ilvl: 73, kind: 'boss', band: 'E3', al: 70, bossId: 'Governor Valderrama' }, 60000)
  assert.ok(plain > 0 && chase / plain > 2 && chase / plain < 4.4, `plain ${plain}, chase ${chase}`)
})
check('boss chases: a listed unique weighs more, Ibarra’s weapons hold 80% base quality, the Ash Warden pays Ember shards 12% of the time', () => {
  const ids = D.BOSS_CHASE['Captain Ibarra'].ids
  const roll = (bossId, n) => G.rollItem({ ilvl: 40, slot: 'weapon', kind: 'boss', magicFind: 0, rng: rng(`c${n}`), band: 'E1', al: 37, forceRarity: 'unique', bossId })
  let a = 0, b = 0
  for (let n = 0; n < 6000; n++) {
    if (ids.includes(roll(undefined, n).uniqueId)) a++
    const it = roll('Captain Ibarra', n)
    if (ids.includes(it.uniqueId)) b++
    assert.ok((it.bq ?? 1) >= 0.8, `bq ${it.bq}`)
  }
  assert.ok(b > a * 1.7, `${a} -> ${b}`)
  const j = fresh({ level: 40 }), r = rng('ember')
  for (let n = 0; n < 5000; n++) I.rollDrop(j, 'boss', { al: 30, magicFind: 0, rng: r, bossId: 'The Ash Warden' })
  assert.ok(Math.abs((j.inventory.ember_shard ?? 0) / 5000 - 0.12) < 0.025, `${j.inventory.ember_shard}`)
})
check('first drops: three are never plain, the first elite leaves a rare weapon of the school and an Etching, an older save gets its weapon from the next boss', () => {
  for (let seed = 0; seed < 40; seed++) {
    const r = rng(`f${seed}`), j = fresh({ weapon: seed % 7 }), got = [], had = j.inventory.orb_transmute ?? 0
    while (got.length < 3) { const it = I.rollDrop(j, 'foot', { al: 1, magicFind: 0, rng: r }); if (it) got.push(it) }
    assert.ok(got.every((it) => it.rarity !== 'normal'))
    const it = I.rollDrop(j, 'elite', { al: 20, magicFind: 0, rng: r }) // every school has a base by then
    legal(it)
    assert.ok(RARE_UP.includes(it.rarity), it.rarity)
    assert.equal(D.BASE_BY_ID[it.baseId].weaponSchool, j.weapon)
    assert.equal(j.inventory.orb_transmute, had + 1)
    I.rollDrop(j, 'elite', { al: 1, magicFind: 0, rng: r })
    assert.equal(j.inventory.orb_transmute, had + 1, 'once per save')
  }
  const old = fresh({ level: 20, mission: 12, weapon: 3 })
  delete old.firstRun
  I.cleanRewards(old)
  assert.deepEqual(old.firstRun, { drops: 3, elite: true, owed: true })
  const it = I.rollDrop(old, 'boss', { al: 20, magicFind: 0, rng: rng('old') })
  assert.ok(RARE_UP.includes(it.rarity) && D.BASE_BY_ID[it.baseId].weaponSchool === 3 && it.ilvl === 23)
  assert.equal(old.firstRun.owed, false)
})
check('War Caches: three slots, rare or better, at least one legendary and no Mythic; the Prologue’s holds three legendaries at item level 6', () => {
  for (let n = 0; n < 1500; n++) {
    const cards = I.rollCache('boss', { ilvl: 73, band: 'E3', magicFind: 0, school: 2, rng: rng(`b${n}`), bossId: 'Governor Valderrama' })
    assert.equal(new Set(cards.map(slotOf)).size, 3)
    assert.ok(cards.some((c) => c.rarity === 'legendary'))
    for (const c of cards) { legal(c); assert.ok(RARE_UP.includes(c.rarity) && !I.isMythic(c)) }
  }
  const j = fresh()
  assert.ok(I.grantCache(j, { al: 3, magicFind: 0, rng: rng('p'), first: true }))
  assert.ok(j.caches[0].length === 3 && j.caches[0].every((c) => c.rarity === 'legendary' && c.ilvl === 6))
})
check('taking a card: it goes to the stash, the other two become tidestones, a full stash refuses and keeps the cache', () => {
  const j = fresh(), had = j.inventory.tidestone ?? 0
  I.grantCache(j, { al: 30, magicFind: 0, rng: rng('t') })
  const cards = j.caches[0], stash = j.stash
  j.stash = Array(300).fill(cards[0])
  assert.equal(I.takeCard(j, 0).ok, false)
  assert.equal(j.caches.length, 1)
  j.stash = stash
  assert.equal(I.takeCard(j, 3).ok, false)
  assert.ok(I.takeCard(j, 1).ok)
  assert.equal(j.caches.length, 0)
  assert.equal(j.stash.at(-1), cards[1])
  assert.equal(j.inventory.tidestone - had, D.SALVAGE_TIDESTONES[cards[0].rarity] + D.SALVAGE_TIDESTONES[cards[2].rarity])
  assert.equal(I.takeCard(j, 0).ok, false)
})
check('the trader: the same stock lays out the same rack, rare at best, no pity moved', () => {
  for (let n = 0; n < 400; n++) {
    const j = fresh({ level: 1 + (n % 70) })
    j.vendor = { seed: n, gen: 0, restocks: 0, level: j.level, caches: 0, sold: [] }
    const pity = structuredClone(j.pity), rack = I.vendorRack(j)
    assert.deepEqual(I.vendorRack(j), rack)
    assert.deepEqual(j.pity, pity)
    assert.equal(new Set(rack.map((i) => i.uid)).size, I.RACK_SIZE)
    for (const it of rack) {
      legal(it)
      assert.ok(['normal', 'magic', 'rare'].includes(it.rarity) && it.cx.n === 1)
      assert.ok(it.ilvl >= j.level && it.ilvl <= Math.min(73, j.level + 3))
    }
  }
})
check('the trader: buying, restocking and caches charge, rise in price and reset with new stock', () => {
  const j = fresh({ level: 20, gold: 0 }), rack = I.vendorRack(j)
  assert.equal(I.buyRack(j, 0).ok, false)
  j.gold = 900000
  assert.ok(I.buyRack(j, 0).ok)
  assert.equal(j.gold, 900000 - I.rackPrice(rack[0]))
  assert.deepEqual(j.stash.at(-1), rack[0])
  assert.equal(I.buyRack(j, 0).ok, false, 'sold once')
  assert.deepEqual(I.vendorRack(j), rack, 'a sale leaves the others in place')
  const held = I.salvageItem(j, rack[0].uid)
  assert.ok(held && !Object.keys(held.bonus).length, 'a bought item pays no salvage bonus')
  const p = I.restockPrice(j), c = I.cachePrice(j)
  assert.ok(I.restockRack(j).ok)
  assert.notDeepEqual(I.vendorRack(j), rack)
  assert.ok(I.restockPrice(j) > p)
  assert.ok(I.buyCache(j, 0, rng('vc')).ok)
  assert.ok(I.cachePrice(j) > c)
  assert.ok(j.caches.at(-1).every((x) => x.cx.n === 1))
  I.newStock(j)
  assert.deepEqual([I.restockPrice(j), I.cachePrice(j)], [p, c])
  for (let n = 0; n < 800; n++) for (const x of I.rollCache('vendor', { ilvl: 73, band: 'E3', magicFind: 0, rng: rng(`v${n}`) })) assert.ok(!I.isMythic(x))
})
check('the loot filter: All hides nothing, Smart keeps rare and better and magic upgrades, Chase keeps legendary and better', () => {
  const it = (rarity, ilvl = 10) => ({ uid: rarity, baseId: 'h_cap', ilvl, rarity, affixes: [] })
  const j = { equipped: {}, lootFilter: 'all' }, hides = (r, al = 10) => I.filterHides(j, it(r), al)
  assert.ok(I.RARITIES_ORDER.every((r) => !hides(r)))
  j.lootFilter = 'smart'
  assert.deepEqual([hides('normal', 5), hides('normal', 6), hides('magic'), hides('rare')], [false, true, false, false])
  j.equipped.helm = { ...it('rare', 70), uid: 'worn' }
  assert.deepEqual([hides('magic'), hides('rare')], [true, false])
  j.lootFilter = 'chase'
  assert.deepEqual(I.RARITIES_ORDER.filter((r) => !hides(r)).sort(), ['ancestral', 'legendary', 'set', 'unique'])
})
check('a branded item refuses every bench change and charges nothing; a favourite is never junk', () => {
  const j = fresh({ level: 60, gold: 900000 })
  for (const m of D.MATERIALS) j.inventory[m.id] = 999
  j.stash = [{ uid: 'b', baseId: 'w_macana', ilvl: 60, rarity: 'legendary', brand: I.BRAND_OUTCOMES[0], affixes: [], sockets: [null], aspect: { id: D.ASPECTS[0].id, roll: 0.5 } }]
  const before = JSON.stringify([j.gold, j.inventory, j.stash])
  const tries = [
    () => I.addSocket(j, 'b'), () => I.extractAspect(j, 'b'), () => I.imprintAspect(j, 'b', D.ASPECTS[0].id), () => I.temperItem(j, 'b', D.TEMPER_MANUALS[0].id, rng(1)),
    () => I.masterwork(j, 'b', rng(1)), () => I.resetMasterwork(j, 'b'),
  ]
  for (const [i, f] of tries.entries()) { const r = f(); assert.equal(r.ok, false, `op ${i}`); assert.match(r.reason, /brand/i, `op ${i}: ${r.reason}`) }
  assert.equal(JSON.stringify([j.gold, j.inventory, j.stash]), before)
  assert.ok(I.toggleJunk(j, 'b').ok && j.stash[0].junk)
  assert.ok(I.toggleFav(j, 'b').ok && j.stash[0].fav && !j.stash[0].junk)
  assert.equal(I.toggleJunk(j, 'b').ok, false)
  assert.ok(I.toggleFav(j, 'b').ok && !j.stash[0].fav)
})
check('Ring of the First Canoe: two worn pieces give the three-piece bonus', () => {
  const set = D.SET_BY_ID.sovereign_tide
  const eq = Object.fromEntries(set.allowedBases.slice(0, 2).map((b, i) => [D.BASE_BY_ID[b].slot, { uid: `s${i}`, baseId: b, ilvl: 60, rarity: 'set', setId: set.id, affixes: [] }]))
  const ring = { uid: 'r', baseId: 'r_ancestor', ilvl: 60, rarity: 'unique', uniqueId: 'm_firstcanoe', affixes: [], uRolls: [0, 0, 0, 0, 0] }
  const life = (e) => I.computeStats(e, zero, 1).stats.lifeOnHit
  assert.equal(life({ ...eq, ring1: ring }) - life(eq), set.threePiece.find((m) => m.stat === 'lifeOnHit').value)
})
check('saves: caches, stock, filter and first run survive a round trip; a bad value falls back to its default and the save loads', () => {
  const keys = ['caches', 'vendor', 'lootFilter', 'firstRun'], copy = (x) => JSON.parse(JSON.stringify(x))
  const j = fresh({ level: 20, lootFilter: 'smart' })
  I.grantCache(j, { al: 20, magicFind: 0, rng: rng('s') })
  I.vendorRack(j)
  const back = copy(j)
  assert.ok(J.validJourney(back))
  for (const k of keys) assert.deepEqual(back[k], copy(j)[k], k)
  const bad = Object.assign(copy(j), { caches: [[1, 2, 3], 'x', copy(j).caches[0].slice(1)], vendor: { seed: 'x' }, lootFilter: 'none', firstRun: 7 })
  assert.ok(J.validJourney(bad))
  assert.deepEqual([bad.caches, bad.vendor, bad.lootFilter, bad.firstRun.drops], [[], null, 'all', 3])
  const older = copy(j)
  for (const k of keys) delete older[k]
  assert.ok(J.validJourney(older))
  assert.deepEqual([older.caches, older.vendor, older.lootFilter], [[], null, 'all'])
})
console.log(`rewards-check: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
