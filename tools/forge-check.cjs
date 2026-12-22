// 0.19 Armory bench: src/game/items/forge.ts. Usage: node tools/forge-check.cjs
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
const ROOT = path.join(__dirname, '..')
const TS_OPTS = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), TS_OPTS).outputText, file)
const req = (rel) => require(path.join(ROOT, rel))
const T = req('src/game/items/types.ts'), D = req('src/game/items/data.ts'), S = req('src/game/items/stats.ts')
const F = req('src/game/items/forge.ts'), M = req('src/game/items/migrate.ts')

let pass = 0, fail = 0
function check(name, fn) {
  try { fn(); pass++ } catch (e) { fail++; console.log(`FAIL ${name}: ${String(e.stack ?? e.message).split('\n').slice(0, 4).join(' | ')}`) }
}

// The aspect data is written by another track: make sure at least one offensive aspect exists.
let ASPECT = D.ASPECTS.find((a) => a.category === 'offensive')
if (!ASPECT) {
  ASPECT = { id: 'fixture_aspect', name: 'Aspect of the Fixture', category: 'offensive', mods: [{ stat: 'dmgInc', lo: 10, hi: 20 }] }
  D.ASPECT_BY_ID[ASPECT.id] = ASPECT
}

// ---------- fixtures ----------
const journey = (over = {}) => ({ equipped: {}, stash: [], inventory: {}, level: 30, pity: { elite: 0 }, gold: 100000, gearVersion: 0, ...over })
let n = 0
const item = (baseId, rarity, over = {}) => ({ uid: `u${++n}`, baseId, ilvl: 40, rarity, affixes: [], ...over })
const dmg = (value = 10) => ({ family: 'dmgInc', side: 'prefix', tier: 1, value })
const crit = (value = 2) => ({ family: 'critChance', side: 'prefix', tier: 1, value })
const seq = (vals) => { let i = 0; return () => vals[Math.min(i++, vals.length - 1)] }
const stashed = (j, it) => { j.stash.push(it); return it.uid }
const wear = (j, slot, it) => { j.equipped = { ...j.equipped, [slot]: it }; return it.uid }
const inStash = (j, uid) => j.stash.find((i) => i.uid === uid)
const stat = (j, k) => S.computeStats(j.equipped, j.attrs).stats[k]
const ok = (r, what) => assert.deepEqual(r, { ok: true }, `${what ?? ''} ${r.reason ?? ''}`)
// A refusal returns { ok: false, reason } and leaves the journey exactly as it was.
function refuses(j, fn, what) {
  const before = structuredClone(j)
  const r = fn()
  assert.equal(r.ok, false, `${what}: should refuse`)
  assert.ok(typeof r.reason === 'string' && r.reason.length > 3, `${what}: reason`)
  assert.deepEqual(j, before, `${what}: journey changed on failure`)
}
const RITE = D.RITES[0], RITE2 = D.RITES[1], INV = D.INVOCATIONS[0], INV2 = D.INVOCATIONS[1]
const GEM1 = D.GEM_BY_ID.gem_guanin_1, GEM5 = D.GEM_BY_ID.gem_guanin_5

// ---------- attributes ----------
check('allocateAttr spends points, creates attrs, bumps gearVersion and shows in computeStats', () => {
  const j = journey({ level: 11 }) // 12 points: 10 for the levels, 2 for the fifth levels
  ok(F.allocateAttr(j, 'might', 4)); ok(F.allocateAttr(j, 'lore'))
  assert.deepEqual(j.attrs, { might: 4, grace: 0, lore: 1, resolve: 0 })
  assert.equal(S.attrPointsLeft(j), 7); assert.equal(j.gearVersion, 2)
  assert.equal(stat(j, 'armor'), 4)
})
check('allocateAttr refuses too many points, zero and a fraction', () => {
  const j = journey({ level: 4 }) // 3 points
  refuses(j, () => F.allocateAttr(j, 'might', 4), 'too many')
  refuses(j, () => F.allocateAttr(j, 'might', 0), 'zero')
  refuses(j, () => F.allocateAttr(j, 'grace', 1.5), 'fraction')
  ok(F.allocateAttr(j, 'grace', 3)); refuses(j, () => F.allocateAttr(j, 'grace'), 'none left')
})
check('respecAttrs refunds every point for respecCost(level) gold', () => {
  const j = journey({ level: 21, gold: 500 })
  refuses(j, () => F.respecAttrs(j), 'nothing allocated')
  ok(F.allocateAttr(j, 'might', 12)); const v = j.gearVersion
  ok(F.respecAttrs(j))
  assert.equal(j.gold, 500 - F.respecCost(21)); assert.equal(F.respecCost(21), 420); assert.equal(F.respecCost(19), 0); assert.ok(S.attrPointsLeft(j) >= 12); assert.equal(j.gearVersion, v + 1)
  ok(F.allocateAttr(j, 'might', 12)); j.gold = 10
  refuses(j, () => F.respecAttrs(j), 'no gold')
})

// ---------- sockets ----------
check('socketCap: slot default, none on gloves and boots', () => {
  assert.equal(F.socketCap(item('w_macana', 'rare')), D.SOCKET_MAX.weapon)
  assert.equal(F.socketCap(item('h_cap', 'rare')), 2); assert.equal(F.socketCap(item('a_shell', 'rare')), 1)
  assert.equal(F.socketCap(item('g_grip', 'rare')), 0); assert.equal(F.socketCap(item('b_sandal', 'rare')), 0)
})
check('addSocket costs a prism up to the cap; refuses without a prism, over the cap, locked, on gloves', () => {
  const j = journey({ inventory: { prism: 3 } })
  const uid = stashed(j, item('a_shell', 'rare'))
  ok(F.addSocket(j, uid)); assert.deepEqual(inStash(j, uid).sockets, [null]); assert.equal(j.inventory.prism, 2)
  refuses(j, () => F.addSocket(j, uid), 'at the cap')
  const w = stashed(j, item('w_macana', 'rare', { locked: true })); refuses(j, () => F.addSocket(j, w), 'locked')
  const g = stashed(j, item('g_grip', 'rare')); refuses(j, () => F.addSocket(j, g), 'gloves')
  const h = stashed(j, item('h_cap', 'rare')); j.inventory.prism = 0; refuses(j, () => F.addSocket(j, h), 'no prism')
  refuses(j, () => F.addSocket(j, 'nope'), 'unknown uid')
  const worn = journey({ inventory: { prism: 1 } }); const wu = wear(worn, 'helm', item('h_cap', 'rare'))
  ok(F.addSocket(worn, wu)); assert.equal(worn.gearVersion, 1); assert.deepEqual(worn.equipped.helm.sockets, [null])
})
check('socketInto: gem effect by slot in computeStats; refusals', () => {
  const j = journey({ level: 20, inventory: { [GEM1.id]: 2, [GEM5.id]: 1 } })
  const w = wear(j, 'weapon', item('w_macana', 'rare', { sockets: [null, null] }))
  const a = wear(j, 'amulet', item('a_shell', 'rare', { sockets: [null] }))
  const before = stat(j, GEM1.weapon.stat)
  refuses(j, () => F.socketInto(j, w, 0, GEM5.id), 'level too low')
  refuses(j, () => F.socketInto(j, w, 5, GEM1.id), 'no such socket')
  refuses(j, () => F.socketInto(j, w, 0, 'gem_nope_1'), 'unknown id')
  refuses(j, () => F.socketInto(j, w, 0, D.GEM_BY_ID.gem_jade_1.id), 'not held')
  ok(F.socketInto(j, w, 0, GEM1.id)); assert.equal(j.inventory[GEM1.id], 1); assert.equal(j.gearVersion, 1)
  assert.equal(Math.round((stat(j, GEM1.weapon.stat) - before) * 100), Math.round(GEM1.weapon.value * 100))
  refuses(j, () => F.socketInto(j, w, 0, GEM1.id), 'taken')
  ok(F.socketInto(j, a, 0, GEM1.id))
  assert.ok(S.computeStats(j.equipped).sources[GEM1.jewelry.stat].some((s) => s.value === GEM1.jewelry.value), 'jewelry effect')
  const sl = S.itemMods(j.equipped.weapon, 'weapon').filter((m) => m.label === GEM1.name)
  assert.deepEqual(sl.map((m) => [m.stat, m.value]), [[GEM1.weapon.stat, GEM1.weapon.value]])
  const locked = wear(j, 'helm', item('h_cap', 'rare', { sockets: [null], locked: true })); j.inventory[GEM1.id] = 1
  refuses(j, () => F.socketInto(j, locked, 0, GEM1.id), 'locked')
})
check('glyphs: one rite and one invocation at most; the pair spells a word in computeStats', () => {
  const j = journey({ inventory: { [RITE.id]: 2, [RITE2.id]: 1, [INV.id]: 2, [INV2.id]: 1 } })
  const h = wear(j, 'helm', item('h_cap', 'rare', { sockets: [null, null] }))
  ok(F.socketInto(j, h, 0, RITE.id))
  refuses(j, () => F.socketInto(j, h, 1, RITE2.id), 'second rite')
  assert.equal(S.computeStats(j.equipped).words.length, 0, 'a lone rite is no word')
  ok(F.socketInto(j, h, 1, INV.id))
  const words = S.computeStats(j.equipped).words
  assert.equal(words.length, 1); assert.equal(words[0].rite.id, RITE.id); assert.equal(words[0].invocation.id, INV.id); assert.equal(words[0].slot, 'helm')
  const w = wear(j, 'weapon', item('w_macana', 'rare', { sockets: [null, null] }))
  ok(F.socketInto(j, w, 0, INV.id)); refuses(j, () => F.socketInto(j, w, 1, INV2.id), 'second invocation')
})
check('unsocket returns the socketable for unsocketCost gold; refuses empty socket and no gold', () => {
  const j = journey({ level: 20, gold: 500, inventory: { [GEM1.id]: 1 } })
  const w = wear(j, 'weapon', item('w_macana', 'rare', { sockets: [null, null] }))
  refuses(j, () => F.unsocket(j, w, 0), 'empty')
  ok(F.socketInto(j, w, 1, GEM1.id)); assert.equal(j.inventory[GEM1.id], 0)
  j.gold = 5; refuses(j, () => F.unsocket(j, w, 1), 'no gold'); j.gold = 500
  const v = j.gearVersion
  ok(F.unsocket(j, w, 1)); assert.equal(j.inventory[GEM1.id], 1); assert.equal(j.gold, 500 - F.unsocketCost(20))
  assert.deepEqual(j.equipped.weapon.sockets, [null, null]); assert.equal(j.gearVersion, v + 1)
  refuses(j, () => F.unsocket(j, w, 9), 'no such socket')
})
check('combineGems: 3 of grade n make 1 of n + 1; grade 5 and short stacks refuse', () => {
  const j = journey({ inventory: { gem_jade_1: 7, gem_jade_4: 3, gem_jade_5: 9, gem_coral_2: 2 } })
  assert.equal(F.GEM_COMBINE_COUNT, 3)
  ok(F.combineGems(j, 'gem_jade_1')); ok(F.combineGems(j, 'gem_jade_1'))
  assert.equal(j.inventory.gem_jade_1, 1); assert.equal(j.inventory.gem_jade_2, 2)
  ok(F.combineGems(j, 'gem_jade_4')); assert.equal(j.inventory.gem_jade_4, 0); assert.equal(j.inventory.gem_jade_5, 10)
  refuses(j, () => F.combineGems(j, 'gem_jade_1'), 'one left')
  refuses(j, () => F.combineGems(j, 'gem_coral_2'), 'two held')
  refuses(j, () => F.combineGems(j, 'gem_jade_5'), 'grade 5')
  refuses(j, () => F.combineGems(j, 'tidestone'), 'not a gem')
})

// ---------- aspects ----------
const legend = (over = {}) => item('w_macana', 'legendary', { affixes: [dmg()], aspect: { id: ASPECT.id, roll: 0.5 }, ...over })
check('extractAspect destroys a stashed legendary, keeps the best roll in the codex and gives essence', () => {
  const j = journey()
  const a = stashed(j, legend()); const b = stashed(j, legend({ aspect: { id: ASPECT.id, roll: 0.9 } })); const c = stashed(j, legend({ aspect: { id: ASPECT.id, roll: 0.2 } }))
  ok(F.extractAspect(j, a)); assert.equal(j.codex[ASPECT.id], 0.5); assert.equal(j.inventory.essence, F.EXTRACT_ESSENCE); assert.equal(inStash(j, a), undefined)
  ok(F.extractAspect(j, b)); assert.equal(j.codex[ASPECT.id], 0.9)
  ok(F.extractAspect(j, c)); assert.equal(j.codex[ASPECT.id], 0.9, 'a worse roll never lowers the codex'); assert.equal(j.inventory.essence, 3 * F.EXTRACT_ESSENCE)
})
check('extractAspect refuses a worn, locked, non-legendary or missing item', () => {
  const j = journey()
  const worn = wear(j, 'weapon', legend()); refuses(j, () => F.extractAspect(j, worn), 'equipped')
  const lk = stashed(j, legend({ locked: true })); refuses(j, () => F.extractAspect(j, lk), 'locked')
  const rare = stashed(j, item('w_macana', 'rare', { affixes: [dmg()] })); refuses(j, () => F.extractAspect(j, rare), 'rare')
  refuses(j, () => F.extractAspect(j, 'nope'), 'unknown')
})
check('imprintAspect turns a rare into a legendary with the codex roll; the codex entry stays; stats follow', () => {
  const j = journey({ codex: { [ASPECT.id]: 0.5 }, inventory: { essence: 10 }, gold: 5000 })
  const uid = stashed(j, item('w_macana', 'rare', { affixes: [dmg()] }))
  const cost = F.imprintCost(inStash(j, uid))
  ok(F.imprintAspect(j, uid, ASPECT.id))
  const it = inStash(j, uid)
  assert.equal(it.rarity, 'legendary'); assert.deepEqual(it.aspect, { id: ASPECT.id, roll: 0.5 }); assert.equal(j.codex[ASPECT.id], 0.5)
  assert.equal(j.inventory.essence, 10 - cost.essence); assert.equal(j.gold, 5000 - cost.gold)
  // overwrite a legendary (reusable codex), and the worn item's stats change
  const wu = wear(j, 'weapon', item('w_macana', 'rare', { affixes: [dmg()] })); const v = j.gearVersion; const base = stat(j, 'dmgInc')
  ok(F.imprintAspect(j, wu, ASPECT.id)); assert.equal(j.gearVersion, v + 1)
  if (ASPECT.mods?.[0]?.stat === 'dmgInc' && !ASPECT.mods[0].when) assert.ok(stat(j, 'dmgInc') > base, 'aspect modifier shows')
})
check('imprintAspect refusals: not in codex, wrong slot, wrong rarity, no essence, no gold, locked', () => {
  const j = journey({ codex: { [ASPECT.id]: 0.5 }, inventory: { essence: 4 }, gold: 5000 })
  const w = stashed(j, item('w_macana', 'rare', { affixes: [dmg()] }))
  refuses(j, () => F.imprintAspect(j, w, 'no_such_aspect'), 'not in codex')
  const helm = stashed(j, item('h_cap', 'rare')); refuses(j, () => F.imprintAspect(j, helm, ASPECT.id), 'offensive aspect on a helm')
  const mag = stashed(j, item('w_macana', 'magic', { affixes: [dmg()] })); refuses(j, () => F.imprintAspect(j, mag, ASPECT.id), 'magic')
  const uq = stashed(j, item('w_macana', 'normal')); refuses(j, () => F.imprintAspect(j, uq, ASPECT.id), 'normal')
  const lk = stashed(j, item('w_macana', 'rare', { locked: true })); refuses(j, () => F.imprintAspect(j, lk, ASPECT.id), 'locked')
  j.inventory.essence = 3; refuses(j, () => F.imprintAspect(j, w, ASPECT.id), 'no essence')
  j.inventory.essence = 4; j.gold = 10; refuses(j, () => F.imprintAspect(j, w, ASPECT.id), 'no gold')
})
check('imprintAspect accepts ring2 for an aspect that lists the ring slots', () => {
  const j = journey({ codex: { [ASPECT.id]: 0.5 }, inventory: { essence: 4 }, gold: 5000 })
  const r = wear(j, 'ring2', item('r_brass', 'rare', { affixes: [dmg()] }))
  ok(F.imprintAspect(j, r, ASPECT.id)); assert.equal(j.equipped.ring2.rarity, 'legendary')
})

// ---------- tempering ----------
const T_CHARGES = D.TEMPER_CHARGES
const MAN = { fury: 'manual_jaguar_fury', trade: 'manual_trader_eye', surf: 'manual_surf_treading', edge: 'manual_edge_binding' } // gloves: offensive, utility, mobility
const learned = (j, ...ids) => { for (const id of ids) { j.inventory[id] = 1; ok(F.learnManual(j, id)) } }
const gloves = (over = {}) => item('g_grip', 'rare', { affixes: [dmg(), crit()], ...over })
check('learnManual spends one from inventory; refuses a repeat, a missing copy and a non-manual', () => {
  const j = journey({ inventory: { [MAN.fury]: 2 } })
  ok(F.learnManual(j, MAN.fury)); assert.deepEqual(j.manuals, [MAN.fury]); assert.equal(j.inventory[MAN.fury], 1)
  refuses(j, () => F.learnManual(j, MAN.fury), 'known')
  refuses(j, () => F.learnManual(j, MAN.trade), 'not held')
  refuses(j, () => F.learnManual(j, 'tidestone'), 'not a manual')
})
check('temperItem rolls a pool entry and value, spends a charge, a whetstone and gold; the value shows in computeStats', () => {
  const j = journey({ inventory: { whetstone: 5 } }); learned(j, MAN.fury)
  const uid = wear(j, 'gloves', gloves()); const gold = j.gold; const v = j.gearVersion
  const cost = F.temperCost(j.equipped.gloves)
  ok(F.temperItem(j, uid, MAN.fury, seq([0, 0.5]))) // pool index 0 (dmgInc 15..20), halfway
  const it = j.equipped.gloves
  assert.deepEqual(it.tempers, [{ manual: MAN.fury, index: 0, value: 17.5 }]); assert.equal(it.temperLeft, T_CHARGES - 1)
  assert.equal(j.inventory.whetstone, 4); assert.equal(j.gold, gold - cost); assert.equal(j.gearVersion, v + 1)
  assert.equal(stat(j, 'dmgInc'), 27.5)
})
check('tempering the same category re-rolls in place; a second category adds; a third is refused', () => {
  const j = journey({ inventory: { whetstone: 9 } }); learned(j, MAN.fury, MAN.trade, MAN.surf)
  const uid = stashed(j, gloves())
  ok(F.temperItem(j, uid, MAN.fury, seq([0, 0])))
  ok(F.temperItem(j, uid, MAN.fury, seq([0.99, 0.999])))
  let it = inStash(j, uid)
  assert.equal(it.tempers.length, 1); assert.equal(it.tempers[0].index, D.MANUAL_BY_ID[MAN.fury].pool.length - 1); assert.equal(it.temperLeft, T_CHARGES - 2)
  ok(F.temperItem(j, uid, MAN.trade, seq([0, 0])))
  it = inStash(j, uid); assert.deepEqual(it.tempers.map((t) => t.manual), [MAN.fury, MAN.trade])
  refuses(j, () => F.temperItem(j, uid, MAN.surf, seq([0, 0])), 'third category')
  ok(F.temperItem(j, uid, MAN.trade, seq([0, 1]))) // re-roll, still two tempers
  assert.equal(inStash(j, uid).tempers.length, 2)
  assert.ok(D.TEMPER_MAX === 2)
})
check('temperItem refusals: charges, rarity, manual unknown or wrong slot, whetstone, gold, locked', () => {
  const j = journey({ inventory: { whetstone: 1 } }); learned(j, MAN.fury, MAN.edge)
  const uid = stashed(j, gloves({ temperLeft: 0 })); refuses(j, () => F.temperItem(j, uid, MAN.fury, seq([0])), 'no charges')
  const mag = stashed(j, item('g_grip', 'magic', { affixes: [dmg()] })); refuses(j, () => F.temperItem(j, mag, MAN.fury, seq([0])), 'magic')
  const ok1 = stashed(j, gloves()); refuses(j, () => F.temperItem(j, ok1, MAN.edge, seq([0])), 'weapon manual on gloves')
  refuses(j, () => F.temperItem(j, ok1, MAN.trade, seq([0])), 'manual not learned')
  refuses(j, () => F.temperItem(j, ok1, 'manual_nope', seq([0])), 'no such manual')
  const lk = stashed(j, gloves({ locked: true })); refuses(j, () => F.temperItem(j, lk, MAN.fury, seq([0])), 'locked')
  j.gold = 5; refuses(j, () => F.temperItem(j, ok1, MAN.fury, seq([0])), 'no gold')
  j.gold = 99999; j.inventory.whetstone = 0; refuses(j, () => F.temperItem(j, ok1, MAN.fury, seq([0])), 'no whetstone')
  j.inventory.whetstone = 5
  for (const r of ['unique', 'set', 'ancestral', 'legendary']) { // other rarities pass the rarity gate
    const it = stashed(j, gloves({ rarity: r })); assert.equal(F.temperItem(j, it, MAN.fury, seq([0, 0])).ok, true, r)
  }
})
check('temperItem uses all 5 charges, then refuses', () => {
  const j = journey({ inventory: { whetstone: 9 } }); learned(j, MAN.fury)
  const uid = stashed(j, gloves())
  for (let i = 0; i < T_CHARGES; i++) ok(F.temperItem(j, uid, MAN.fury, seq([0.1, 0.1])), `use ${i}`)
  assert.equal(inStash(j, uid).temperLeft, 0); refuses(j, () => F.temperItem(j, uid, MAN.fury, seq([0])), 'spent')
})

// ---------- masterwork ----------
const MW_INV = { mw_coral: 99, mw_guanin: 99, mw_sunstone: 99, tidestone: 99 }
check('masterwork: pays MW_COST each rank, adds a crit at ranks 4, 8 and 12 only, stops at 12', () => {
  const j = journey({ inventory: { ...MW_INV, whetstone: 3 }, gold: 100000 }); learned(j, MAN.fury)
  const uid = wear(j, 'gloves', gloves())
  ok(F.temperItem(j, uid, MAN.fury, seq([0, 0]))) // 3 rolled entries: affixes 0, 1 and temper 2
  const rng = seq([0.1, 0.5, 0.99])
  const log = []
  for (let rank = 1; rank <= 12; rank++) {
    const gold = j.gold, mats = { ...j.inventory }, cost = D.MW_COST[rank - 1], v = j.gearVersion
    ok(F.masterwork(j, uid, rng), `rank ${rank}`)
    assert.equal(j.equipped.gloves.mw.rank, rank); assert.equal(j.gold, gold - cost.gold); assert.equal(j.gearVersion, v + 1)
    for (const [id, c] of Object.entries(cost.mats)) assert.equal(j.inventory[id], mats[id] - c, `${id} at rank ${rank}`)
    log.push(j.equipped.gloves.mw.crits.length)
  }
  assert.deepEqual(log, [0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3])
  assert.deepEqual(j.equipped.gloves.mw.crits, [0, 1, 2]); for (const c of j.equipped.gloves.mw.crits) assert.ok(c >= 0 && c < 3)
  refuses(j, () => F.masterwork(j, uid, rng), 'rank 12')
})
check('masterwork changes computeStats: +4% a rank and +25% per crit, on affixes and tempers', () => {
  const j = journey({ inventory: { ...MW_INV, whetstone: 3 } }); learned(j, MAN.fury)
  const uid = wear(j, 'gloves', gloves({ affixes: [dmg(10)] }))
  ok(F.temperItem(j, uid, MAN.fury, seq([0, 0.5]))) // dmgInc 17.5 as entry 1 (after the one affix)
  assert.equal(stat(j, 'dmgInc'), 27.5)
  const rng = seq([0, 0.99]) // crit 1 on entry 0 (the affix), crit 2 on entry 1 (the temper)
  for (let i = 0; i < 4; i++) ok(F.masterwork(j, uid, rng))
  const it = j.equipped.gloves; assert.deepEqual(it.mw.crits, [0])
  const r = (x) => Math.round(x * 100) / 100
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.011, `${a} != ${b}`)
  near(stat(j, 'dmgInc'), r(10 * S.mwMult(it, 0)) + r(17.5 * S.mwMult(it, 1))); near(S.mwMult(it, 0), 1.16 * 1.25); near(S.mwMult(it, 1), 1.16)
  near(stat(j, 'dmgInc'), 14.5 + 20.3)
  for (let i = 0; i < 4; i++) ok(F.masterwork(j, uid, rng))
  assert.deepEqual(j.equipped.gloves.mw.crits, [0, 1])
  const it8 = j.equipped.gloves
  near(stat(j, 'dmgInc'), r(10 * S.mwMult(it8, 0)) + r(17.5 * S.mwMult(it8, 1))); near(S.mwMult(it8, 1), 1.32 * 1.25)
})
check('masterwork refusals: no gold, no material, no affix, locked; failure keeps the journey', () => {
  const j = journey({ inventory: { ...MW_INV } })
  const uid = stashed(j, gloves())
  j.gold = 10; refuses(j, () => F.masterwork(j, uid, seq([0])), 'no gold')
  j.gold = 99999; j.inventory.mw_coral = 1; refuses(j, () => F.masterwork(j, uid, seq([0])), 'no coral')
  j.inventory.mw_coral = 9
  const plain = stashed(j, item('g_grip', 'normal')); refuses(j, () => F.masterwork(j, plain, seq([0])), 'no affixes')
  const lk = stashed(j, gloves({ locked: true })); refuses(j, () => F.masterwork(j, lk, seq([0])), 'locked')
  refuses(j, () => F.masterwork(j, 'nope', seq([0])), 'unknown uid')
})
check('resetMasterwork clears the rank for mwResetCost gold', () => {
  const j = journey({ inventory: { ...MW_INV } })
  const uid = wear(j, 'gloves', gloves())
  refuses(j, () => F.resetMasterwork(j, uid), 'no masterwork')
  for (let i = 0; i < 4; i++) ok(F.masterwork(j, uid, seq([0])))
  const cost = F.mwResetCost(j.equipped.gloves); assert.ok(cost > 0)
  j.gold = cost - 1; refuses(j, () => F.resetMasterwork(j, uid), 'no gold'); j.gold = 1000
  ok(F.resetMasterwork(j, uid)); assert.equal(j.equipped.gloves.mw, undefined); assert.equal(j.gold, 1000 - cost); assert.equal(stat(j, 'dmgInc'), 10)
})

// ---------- junk and vault ----------
check('toggleJunk flips stash items; refuses locked, worn and unknown; salvageJunk salvages them', () => {
  const j = journey()
  const a = stashed(j, item('w_macana', 'rare')), b = stashed(j, item('h_cap', 'magic')), keep = stashed(j, item('g_grip', 'rare'))
  const lk = stashed(j, item('w_macana', 'rare', { locked: true })); const worn = wear(j, 'ring1', item('r_brass', 'rare'))
  refuses(j, () => F.toggleJunk(j, lk), 'locked'); refuses(j, () => F.toggleJunk(j, worn), 'worn'); refuses(j, () => F.toggleJunk(j, 'nope'), 'unknown')
  ok(F.toggleJunk(j, a)); ok(F.toggleJunk(j, b)); ok(F.toggleJunk(j, keep)); ok(F.toggleJunk(j, keep)) // keep is flipped back
  assert.equal(inStash(j, a).junk, true); assert.equal(inStash(j, keep).junk, false)
  const r = F.salvageJunk(j)
  assert.deepEqual(r, { count: 2, tidestones: D.SALVAGE_TIDESTONES.rare + D.SALVAGE_TIDESTONES.magic })
  assert.equal(j.inventory.tidestone, r.tidestones); assert.deepEqual(j.stash.map((i) => i.uid), [keep, lk])
  assert.deepEqual(F.salvageJunk(j), { count: 0, tidestones: 0 })
})
check('salvageJunk skips an item locked after it was marked', () => {
  const j = journey(); const a = stashed(j, item('w_macana', 'rare'))
  ok(F.toggleJunk(j, a)); j.stash[0] = { ...j.stash[0], locked: true }
  assert.deepEqual(F.salvageJunk(j), { count: 0, tidestones: 0 }); assert.equal(j.stash.length, 1)
})
check('vault: stash <-> gearVault, created on first use, honours GEAR_VAULT_MAX and STASH_MAX', () => {
  const j = journey(); const a = stashed(j, item('w_macana', 'rare')); const worn = wear(j, 'helm', item('h_cap', 'rare'))
  refuses(j, () => F.moveToVault(j, worn), 'worn'); refuses(j, () => F.moveToVault(j, 'nope'), 'unknown'); refuses(j, () => F.moveFromVault(j, a), 'not in the vault')
  ok(F.moveToVault(j, a)); assert.equal(j.stash.length, 0); assert.equal(j.gearVault.length, 1); assert.equal(j.gearVault[0].uid, a)
  ok(F.moveFromVault(j, a)); assert.equal(j.gearVault.length, 0); assert.equal(j.stash[0].uid, a)
  const full = journey({ gearVault: Array.from({ length: F.GEAR_VAULT_MAX }, () => item('h_cap', 'rare')) }); const b = stashed(full, item('w_macana', 'rare'))
  refuses(full, () => F.moveToVault(full, b), 'vault full')
  const jam = journey({ stash: Array.from({ length: M.STASH_MAX }, () => item('h_cap', 'rare')), gearVault: [item('w_macana', 'rare', { uid: 'vv' })] })
  refuses(jam, () => F.moveFromVault(jam, 'vv'), 'stash full')
})
check('every refusal carries a reason and a journey without optional fields stays without them', () => {
  const j = journey()
  refuses(j, () => F.allocateAttr(j, 'might', 99), 'attrs'); refuses(j, () => F.moveFromVault(j, 'x'), 'vault'); refuses(j, () => F.learnManual(j, 'manual_nope'), 'manuals')
  for (const k of ['attrs', 'gearVault', 'codex', 'manuals']) assert.equal(k in j, false, k)
})

const C = req('src/game/items/craft.ts'), G = req('src/game/items/generate.ts'), P = req('src/game/progression.ts')
const lcg = (s) => () => (s = (s * 48271) % 2147483647) / 2147483647
check('salvage gives socketed gems and glyphs back whole', () => {
  const j = journey(), uid = stashed(j, item('w_macana', 'rare', { sockets: ['gem_jade_3', 'gem_jade_3', null] }))
  const r = C.salvageItem(j, uid)
  assert.deepEqual(r.gems, { gem_jade_3: 2 }); assert.equal(j.inventory.gem_jade_3, 2); assert.equal(j.stash.length, 0)
})
check('a favourite is never salvaged or junked, and unmarking frees it', () => {
  const j = journey(), uid = stashed(j, item('h_cap', 'rare', { junk: true }))
  ok(C.toggleFav(j, uid)); assert.equal(inStash(j, uid).fav, true); assert.equal(inStash(j, uid).junk, false)
  refuses(j, () => F.toggleJunk(j, uid), 'junk a favourite')
  assert.equal(C.salvageItem(j, uid), null); assert.equal(F.salvageJunk(j).count, 0); assert.equal(j.stash.length, 1)
  ok(C.toggleFav(j, uid)); assert.equal('fav' in inStash(j, uid), false); assert.ok(C.salvageItem(j, uid))
})
check('sealed bundles never beat drops of the same level', () => {
  for (const level of [1, 12, 30, 60]) {
    const rng = lcg(7 + level), dropRng = lcg(99 + level), n = 1500
    let top = 0, dropTop = 0
    for (let i = 0; i < n; i++) {
      const slot = C.BUNDLE_SLOTS[i % C.BUNDLE_SLOTS.length], it = C.rollBundle(level, slot, 1, rng)
      assert.ok(it.ilvl <= level, `ilvl ${it.ilvl} over ${level}`)
      assert.ok(['magic', 'rare', 'legendary'].includes(it.rarity), it.rarity)
      assert.equal(D.BASE_BY_ID[it.baseId].slot, slot); assert.equal(it.cx.n, 1)
      if (it.rarity === 'legendary') top++
      const d = G.rollItem({ ilvl: level, slot, kind: 'elite', magicFind: 0, rng: dropRng, sure: true, school: 1, band: P.bandOf(level) })
      if (!['normal', 'magic', 'rare'].includes(d.rarity)) dropTop++
    }
    assert.ok(top <= dropTop * 1.25 + 5, `level ${level}: ${top} legendary bundles against ${dropTop} better drops`)
  }
})
check('a bundle costs its price once, and refuses a full bag or a short purse', () => {
  const j = journey({ gold: C.bundlePrice(30, 'amulet') })
  const r = C.buyBundle(j, 'amulet', lcg(3))
  assert.equal(r.ok, true); assert.equal(j.gold, 0); assert.equal(j.stash[0].uid, r.item.uid)
  refuses(j, () => C.buyBundle(j, 'amulet', lcg(3)), 'no gold')
  const full = journey({ stash: Array.from({ length: M.STASH_MAX }, () => item('h_cap', 'rare')) })
  refuses(full, () => C.buyBundle(full, 'helm', lcg(3)), 'full bag')
  assert.ok(C.bundlePrice(30, 'amulet') > C.bundlePrice(30, 'helm'))
})

check('a branded item takes no craft, but its gems still move', () => {
  const it = item('h_cap', 'legendary', { brand: { o: 'ash' }, sockets: ['gem_x'], mw: { rank: 1, crits: [] } })
  const j = journey({ stash: [it] })
  for (const f of [() => F.addSocket(j, it.uid), () => F.temperItem(j, it.uid, 'any', () => 0), () => F.masterwork(j, it.uid, () => 0), () => F.resetMasterwork(j, it.uid), () => F.imprintAspect(j, it.uid, ASPECT.id)]) refuses(j, f, 'branded')
  ok(F.unsocket(j, it.uid, 0), 'unsocket')
})

check('extracting an aspect returns the gems and spares a favourite', () => {
  const it = item('h_cap', 'legendary', { aspect: { id: ASPECT.id, roll: 0.5 }, sockets: ['gem_x', null] })
  const j = journey({ stash: [{ ...it, fav: true }] })
  refuses(j, () => F.extractAspect(j, it.uid), 'favourite')
  j.stash = [it]
  ok(F.extractAspect(j, it.uid), 'extract')
  assert.equal(j.inventory.gem_x, 1)
})

console.log(`forge-check: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
