// 0.19 Armory: save format and generation rules for the new item fields. Usage: node tools/armory-save-check.cjs
// A 0.18 save loads unchanged with safe defaults; every bad new field is dropped or reset; the generator keeps its caps.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
const ROOT = path.join(__dirname, '..')
const TS_OPTS = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), TS_OPTS).outputText, file)
const req = (rel) => require(path.join(ROOT, rel))
const store = new Map()
global.localStorage = {
  getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k),
  key: (i) => Array.from(store.keys())[i] ?? null, get length() { return store.size },
}
const J = req('src/game/journey.ts'), C = req('src/game/catalog.ts'), D = req('src/game/items/data.ts'), G = req('src/game/items/generate.ts')
const T = req('src/game/items/types.ts'), F = req('src/game/items/forge.ts'), P = req('src/game/progression.ts')

let pass = 0, fail = 0
function check(name, fn) {
  try { fn(); pass++ } catch (e) { fail++; console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`) }
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }
const clone = (x) => JSON.parse(JSON.stringify(x))
const capOf = (b) => b.maxSockets ?? D.SOCKET_MAX[b.slot]
let n = 0
const mk = (baseId, over = {}) => ({ uid: `t${++n}`, baseId, ilvl: 70, rarity: 'normal', affixes: [], ...over })
const load = (save) => { store.clear(); store.set(J.key, JSON.stringify(save)); const r = J.readSlot(C.defaults); store.clear(); return r }

// ---------- fixtures (the content data may be partial or empty: add what a rule needs, once) ----------
const SLOT_ALL = [...T.SLOTS]
const fxAspect = (id, category) => { const a = { id, name: `Fixture ${id}`, category, mods: [{ stat: 'dmgInc', lo: 5, hi: 10 }] }; D.ASPECTS.push(a); D.ASPECT_BY_ID[id] = a; return a }
const fxManual = (id, category, slots = SLOT_ALL) => {
  const m = { id, name: `Fixture ${id}`, category, slots, pool: [{ stat: 'dmgInc', lo: 2, hi: 4 }, { stat: 'critChance', lo: 1, hi: 2 }, { stat: 'attackSpeed', lo: 1, hi: 2 }] }
  D.TEMPER_MANUALS.push(m); D.MANUAL_BY_ID[id] = m; return m
}
const aspOff = fxAspect('fx_asp_off', 'offensive'), aspDef = fxAspect('fx_asp_def', 'defensive'), aspMob = fxAspect('fx_asp_mob', 'mobility')
const manW1 = fxManual('fx_man_w1', 'weapons'), manW2 = fxManual('fx_man_w2', 'weapons'), manOff = fxManual('fx_man_off', 'offensive')
const manHelm = fxManual('fx_man_helm', 'defensive', ['helm'])
const WEAPON = D.BASES.find((b) => b.slot === 'weapon' && capOf(b) === 2 && b.reqLevel <= 1)
const LEGS = D.BASES.find((b) => b.slot === 'legs' && b.reqLevel <= 1)
const RING = D.BASES.find((b) => b.slot === 'ring1' && b.reqLevel <= 1)
const BOOTS = D.BASES.find((b) => b.slot === 'boots')
const AMULET = D.BASES.find((b) => b.slot === 'amulet')
const GEM = D.GEMS[0]?.id, RITES = D.RITES.map((r) => r.id), INVS = D.INVOCATIONS.map((r) => r.id)
assert.ok(WEAPON && LEGS && RING && BOOTS && AMULET && GEM && RITES.length > 1 && INVS.length > 1, 'content data for the fixtures is missing')
const critDmg = D.AFFIX_FAMILY_BY_ID.critDamage
const greaterRoll = (fam, tier = 8) => ({ family: fam.id, side: fam.side, tier, value: Math.round(G.valueRange(fam, tier)[0] * 100) / 100 + 0.01 })
const ok = (item) => { const v = G.validateItem(item); assert.ok(v.ok, `${v.reason}: ${JSON.stringify(item)}`) }
const rejected = (item, re) => { const v = G.validateItem(item); assert.equal(v.ok, false, `accepted ${JSON.stringify(item)}`); if (re) assert.match(v.reason, re) }

// ---------- a 0.18 save ----------
const NEW_FIELDS = ['attrs', 'gearVault', 'codex', 'manuals']
const old18 = () => {
  const j = clone(J.fresh())
  for (const k of NEW_FIELDS) delete j[k]
  j.level = 12
  j.equipped.helm = mk('h_cap', { ilvl: 3 })
  j.stash = [mk('c_jerkin', { rarity: 'magic', ilvl: 5, affixes: [{ family: 'lifeInc', side: 'prefix', tier: 1, value: 3 }] })]
  return j
}
check('a 0.18 save loads with zeros and empty values and every other field deep-equal', () => {
  const save = old18(), got = load(save)
  assert.equal(got.error, '')
  assert.deepEqual(got.journey, { ...save, attrs: { might: 0, grace: 0, lore: 0, resolve: 0 }, gearVault: [], codex: {}, manuals: [] })
  assert.deepEqual(got.journey.quarantinedItems, [])
})
check('validJourney accepts a 0.18 object and fills the defaults in place; a fresh journey is valid', () => {
  const j = old18()
  assert.ok(J.validJourney(j)); assert.deepEqual([j.attrs, j.gearVault, j.codex, j.manuals], [{ might: 0, grace: 0, lore: 0, resolve: 0 }, [], {}, []])
  assert.ok(J.validJourney(J.fresh()))
})
check('a 0.18 v3 save migrates and gets the new fields', () => {
  const v3 = clone(J.fresh()); for (const k of ['equipped', 'stash', 'pity', 'tide', 'gearVersion', 'quarantinedItems', ...NEW_FIELDS]) delete v3[k]
  v3.schemaVersion = 3
  store.clear(); store.set(J.keyV3, JSON.stringify(v3))
  const j = J.readSlot(C.defaults).journey; store.clear()
  assert.equal(j.schemaVersion, 4); assert.deepEqual(j.attrs, { might: 0, grace: 0, lore: 0, resolve: 0 }); assert.deepEqual(j.gearVault, [])
})
check('legs equips, saves and loads back', () => {
  const j = J.fresh(); j.level = 20
  const it = mk('' + LEGS.id, { ilvl: 5 }); j.stash.push(it)
  assert.ok(J.equipGear(j, it).ok); assert.equal(j.equipped.legs.uid, it.uid)
  assert.ok(J.validJourney(j)); store.clear(); assert.ok(J.save(j))
  const back = J.readSlot(C.defaults).journey; store.clear()
  assert.deepEqual(back.equipped.legs, it); assert.equal(back.quarantinedItems.length, 0)
})

// ---------- bad new fields on a journey ----------
const asp3 = [aspOff.id, aspDef.id, aspMob.id], man2 = [manW1.id, manOff.id]
check('attrs: invalid entries become 0, valid ones stay; exactly the points of the level are fine; one over resets all four', () => {
  const s = old18(); s.attrs = { might: 3, grace: -1, lore: 2.5, resolve: 'x' }
  assert.deepEqual(load(s).journey.attrs, { might: 3, grace: 0, lore: 0, resolve: 0 })
  s.level = 5; s.attrs = { might: 2, grace: 2, lore: 0, resolve: 0 }
  assert.deepEqual(load(s).journey.attrs, { might: 2, grace: 2, lore: 0, resolve: 0 })
  s.attrs = { might: 2, grace: 2, lore: 2, resolve: 0 }
  assert.deepEqual(load(s).journey.attrs, { might: 0, grace: 0, lore: 0, resolve: 0 })
  s.attrs = 'many'; assert.deepEqual(load(s).journey.attrs, { might: 0, grace: 0, lore: 0, resolve: 0 })
})
check('codex: known aspect ids keep their value clamped 0..1; unknown ids and non-numbers are dropped', () => {
  const s = old18(); s.codex = { [asp3[0]]: 0.5, [asp3[1]]: 7, [asp3[2]]: -2, nope: 1, __proto__x: 0.2 }
  s.codex['constructor'] = 1
  assert.deepEqual(load(s).journey.codex, { [asp3[0]]: 0.5, [asp3[1]]: 1, [asp3[2]]: 0 })
  s.codex = { [asp3[0]]: 'high' }; assert.deepEqual(load(s).journey.codex, {})
  s.codex = [1, 2]; assert.deepEqual(load(s).journey.codex, {})
})
check('manuals: known ids only, once each', () => {
  const s = old18(); s.manuals = [man2[0], man2[0], 'nope', 5, man2[1]]
  assert.deepEqual(load(s).journey.manuals, man2)
  s.manuals = 'x'; assert.deepEqual(load(s).journey.manuals, [])
})
check('gearVault: valid items stay, at most GEAR_VAULT_MAX; invalid and surplus items are quarantined like stash items', () => {
  const s = old18()
  s.gearVault = [...Array.from({ length: F.GEAR_VAULT_MAX + 4 }, () => mk('h_cap', { ilvl: 3 })), { junk: true }, mk('no_such_base')]
  const j = load(s).journey
  assert.equal(j.gearVault.length, F.GEAR_VAULT_MAX)
  assert.equal(j.quarantinedItems.filter((q) => q.reason.startsWith('gearVault')).length, 6)
  s.gearVault = 'x'; assert.deepEqual(load(s).journey.gearVault, [])
})
check('an item with a bad new field keeps its place and loses only that field', () => {
  const cases = [
    ['sockets', mk(WEAPON.id, { sockets: [null, null, null] })],
    ['sockets', mk(WEAPON.id, { sockets: ['no_such_gem'] })],
    ['aspect', mk(WEAPON.id, { rarity: 'rare', aspect: { id: aspOff.id, roll: 0.5 } })],
    ['tempers', mk(WEAPON.id, { tempers: [{ manual: 'nope', index: 0, value: 1 }] })],
    ['temperLeft', mk(WEAPON.id, { temperLeft: 99 })],
    ['mw', mk(WEAPON.id, { mw: { rank: 4, crits: [] } })],
    ['junk', mk(WEAPON.id, { junk: 'yes' })],
  ]
  const s = old18(); s.stash = cases.map(([, it]) => it)
  const j = load(s).journey
  assert.equal(j.stash.length, cases.length)
  cases.forEach(([field, it], i) => {
    const got = j.stash[i]
    assert.equal(got.uid, it.uid); assert.equal(got[field], undefined, `${field} survived`); assert.ok(G.validateItem(got).ok)
    assert.deepEqual({ ...got }, (({ [field]: _x, ...rest }) => rest)(it))
  })
  assert.ok(j.quarantinedItems.every((q) => /repaired, kept in play/.test(q.reason)), 'nothing quarantined as a failed item')
})
check('a legendary with a broken aspect becomes a rare; a good new-field item passes through untouched', () => {
  const lost = mk(WEAPON.id, { rarity: 'legendary', aspect: { id: 'nope', roll: 0.2 } })
  const good = mk(WEAPON.id, {
    rarity: 'legendary', aspect: { id: aspOff.id, roll: 0.25 }, sockets: [GEM, null], tempers: [{ manual: manW1.id, index: 1, value: 1.5 }],
    temperLeft: 4, mw: { rank: 5, crits: [0] }, junk: true,
  })
  const s = old18(); s.stash = [lost, good]
  const j = load(s).journey
  assert.equal(j.stash[0].rarity, 'rare'); assert.equal(j.stash[0].aspect, undefined); assert.deepEqual(j.stash[1], good)
})
check('an item that fails the old rules is still quarantined, not repaired by the new code', () => {
  const s = old18(); s.stash = [mk('c_mail', { affixes: [{ family: 'spirit', side: 'suffix', tier: 1, value: 2 }] }), mk('c_jerkin', { rarity: 'unique' })]
  const got = load(s).journey
  assert.equal(got.stash.length, 0)
  assert.ok(got.quarantinedItems.length >= 2)
})
check('validJourney refuses a present but bad attrs, gearVault, codex or manuals', () => {
  const base = () => { const j = J.fresh(); j.level = 5; return j }
  const bad = [['attrs', { might: 6, grace: 0, lore: 0, resolve: 0 }], ['attrs', { might: 1, grace: 0, lore: 0 }], ['gearVault', Array.from({ length: F.GEAR_VAULT_MAX + 1 }, () => mk('h_cap', { ilvl: 3 }))],
    ['gearVault', [{ x: 1 }]], ['codex', { nope: 0.5 }], ['codex', { [asp3[0]]: 2 }], ['manuals', [man2[0], man2[0]]], ['manuals', ['nope']]]
  bad.push(['cave', null], ['aboard', null])
  for (const [k, v] of bad) { const j = base(); j[k] = v; assert.equal(J.validJourney(j), false, `${k} ${JSON.stringify(v).slice(0, 40)}`) }
  const j = base(); j.attrs = { might: 4, grace: 0, lore: 0, resolve: 0 }; j.codex = { [asp3[0]]: 1 }; j.manuals = [man2[0]]; j.gearVault = [mk('h_cap', { ilvl: 3 })]
  assert.ok(J.validJourney(j))
})
check('a pile of 40 drops on the ground survives a save and load', () => {
  const j = J.fresh(); j.level = 5; j.left = Array.from({ length: 40 }, (_, i) => ({ ...mk('h_cap', { ilvl: 3 }), uid: 'g' + i }))
  assert.ok(J.validJourney(j)); store.clear(); assert.ok(J.save(j))
  const back = J.readSlot(C.defaults).journey; store.clear()
  assert.equal(back.left.length, 40)
})
check('an expedition carries its own copy of attrs, codex and manuals', () => {
  const camp = J.fresh(); camp.level = 20; camp.attrs.might = 5; camp.codex = { [asp3[0]]: 0.4 }; camp.manuals = [man2[0]]; camp.flags.push('campaign_complete')
  const run = J.expedition(C.defaults, 0, false, camp)
  assert.deepEqual([run.attrs, run.codex, run.manuals], [camp.attrs, camp.codex, camp.manuals]); assert.notEqual(run.attrs, camp.attrs)
})

// ---------- catalog rows ----------
check('the catalog has a row for every gem, rite, invocation, manual and new material, none for sale', () => {
  for (const g of D.GEMS) assert.deepEqual(C.items[g.id], { name: g.name, sell: 6 * g.grade ** 2, buy: 0, kind: 'Gem' }, g.id)
  for (const g of [...D.RITES, ...D.INVOCATIONS]) assert.deepEqual(C.items[g.id], { name: g.name, sell: 20 * g.tier, buy: 0, kind: 'Glyph' }, g.id)
  for (const m of D.TEMPER_MANUALS) if (!m.id.startsWith('fx_')) assert.deepEqual(C.items[m.id], { name: m.name, sell: 60, buy: 0, kind: 'Manual' }, m.id)
  for (const id of ['prism', 'essence', 'whetstone', 'mw_coral', 'mw_guanin', 'mw_sunstone']) assert.deepEqual([C.items[id].kind, C.items[id].sell, C.items[id].buy], ['Material', 0, 0], id)
  assert.ok(D.GEMS.length >= 35 && D.RITES.length >= 12 && D.INVOCATIONS.length >= 12)
  const j = J.fresh(); j.inventory[GEM] = 3; j.inventory.prism = 2; j.inventory[RITES[0]] = 1; assert.ok(J.validJourney(j))
})

// ---------- validateItem: one accept and one reject per rule ----------
check('tier 8 is legal on any family from ilvl 60 on a rare or better item, and only then', () => {
  const g = greaterRoll(critDmg)
  ok(mk(WEAPON.id, { rarity: 'rare', ilvl: 60, affixes: [g] }))
  ok(mk(WEAPON.id, { rarity: 'legendary', ilvl: 60, aspect: { id: aspOff.id, roll: 0.5 }, affixes: [g] }))
  rejected(mk(WEAPON.id, { rarity: 'rare', ilvl: 59, affixes: [g] }), /gate/)
  rejected(mk(WEAPON.id, { rarity: 'magic', ilvl: 60, affixes: [g] }), /tier 8/)
  rejected(mk(WEAPON.id, { rarity: 'rare', ilvl: 60, affixes: [{ ...g, tier: 9 }] }), /tier/)
  rejected(mk(WEAPON.id, { rarity: 'ancestral', ilvl: 60, affixes: [] }), /ancestral/)
  assert.deepEqual(G.valueRange(critDmg, 8), [22 * 1.25 * 1.5, 28 * 1.25 * 1.5]); assert.deepEqual(G.valueRange(D.AFFIX_FAMILY_BY_ID.dmgInc, 8), D.GREATER_DMG_RANGE)
})
check('sockets: within the cap, known ids, one rite and one invocation at most', () => {
  ok(mk(WEAPON.id, { sockets: [null, GEM] })); ok(mk(WEAPON.id, { sockets: [RITES[0], INVS[0]] })); ok(mk(RING.id, { sockets: [null] }))
  rejected(mk(WEAPON.id, { sockets: [null, null, null] }), /sockets/); rejected(mk(BOOTS.id, { sockets: [null] }), /sockets/)
  rejected(mk(WEAPON.id, { sockets: ['nope'] }), /unknown/); rejected(mk(WEAPON.id, { sockets: [RITES[0], RITES[1]] }), /rite/)
  rejected(mk(WEAPON.id, { sockets: [INVS[0], INVS[1]] }), /invocation/); rejected(mk(WEAPON.id, { sockets: 'x' }))
})
check('aspect: required on legendary and only there, known id, roll 0..1, slot allowed', () => {
  ok(mk(WEAPON.id, { rarity: 'legendary', aspect: { id: aspOff.id, roll: 0 } })); ok(mk(WEAPON.id, { rarity: 'legendary', aspect: { id: aspOff.id, roll: 1 } }))
  rejected(mk(WEAPON.id, { rarity: 'legendary' }), /aspect/); rejected(mk(WEAPON.id, { rarity: 'rare', aspect: { id: aspOff.id, roll: 0.5 } }), /non-legendary/)
  rejected(mk(WEAPON.id, { rarity: 'legendary', aspect: { id: 'nope', roll: 0.5 } }), /unknown/)
  rejected(mk(WEAPON.id, { rarity: 'legendary', aspect: { id: aspOff.id, roll: 1.01 } }), /roll/); rejected(mk(WEAPON.id, { rarity: 'legendary', aspect: { id: aspOff.id, roll: NaN } }), /roll/)
  rejected(mk(WEAPON.id, { rarity: 'legendary', aspect: { id: aspDef.id, roll: 0.5 } }), /not allowed/)
  ok(mk(RING.id, { rarity: 'legendary', aspect: { id: aspOff.id, roll: 0.5 } }))
  ok(mk(LEGS.id, { rarity: 'legendary', aspect: { id: aspDef.id, roll: 0.5 } }))
})
check('tempers: at most TEMPER_MAX, known manual, index in the pool, allowed on the slot, one per category, finite value', () => {
  const t = (m, index = 0, value = 2) => ({ manual: m.id, index, value })
  ok(mk(WEAPON.id, { tempers: [t(manW1)] })); ok(mk(WEAPON.id, { tempers: [t(manW1), t(manOff, 2)] }))
  rejected(mk(WEAPON.id, { tempers: [t(manW1), t(manOff), t(manW2)] }), /too many/)
  rejected(mk(WEAPON.id, { tempers: [{ manual: 'nope', index: 0, value: 1 }] }), /manual/)
  rejected(mk(WEAPON.id, { tempers: [t(manW1, 3)] }), /index/); rejected(mk(WEAPON.id, { tempers: [t(manW1, -1)] }), /index/)
  rejected(mk(WEAPON.id, { tempers: [t(manHelm)] }), /not allowed/); rejected(mk(WEAPON.id, { tempers: [t(manW1), t(manW2)] }), /category/)
  rejected(mk(WEAPON.id, { tempers: [t(manW1, 0, Infinity)] }), /finite/)
})
check('temperLeft: an integer 0..TEMPER_CHARGES', () => {
  for (const v of [0, 3, D.TEMPER_CHARGES]) ok(mk(WEAPON.id, { temperLeft: v }))
  for (const v of [D.TEMPER_CHARGES + 1, -1, 1.5, '2']) rejected(mk(WEAPON.id, { temperLeft: v }), /temperLeft/)
})
check('mw: rank 0..12, crits = floor(rank / 4) indexes below affixes + tempers', () => {
  const a = [greaterRoll(critDmg, 1)]
  ok(mk(WEAPON.id, { mw: { rank: 0, crits: [] } })); ok(mk(WEAPON.id, { rarity: 'rare', affixes: a, mw: { rank: 4, crits: [0] } })); ok(mk(WEAPON.id, { rarity: 'rare', affixes: a, mw: { rank: 7, crits: [0] } }))
  rejected(mk(WEAPON.id, { mw: { rank: 13, crits: [] } }), /rank/); rejected(mk(WEAPON.id, { rarity: 'rare', affixes: a, mw: { rank: 4, crits: [] } }), /crits/)
  rejected(mk(WEAPON.id, { rarity: 'rare', affixes: a, mw: { rank: 4, crits: [1] } }), /crit index/); rejected(mk(WEAPON.id, { rarity: 'rare', affixes: a, mw: { rank: 1.5, crits: [] } }), /rank/)
  ok(mk(WEAPON.id, { rarity: 'rare', affixes: a, tempers: [{ manual: manW1.id, index: 0, value: 2 }], mw: { rank: 4, crits: [1] } }))
})
check('junk is a boolean', () => { ok(mk(WEAPON.id, { junk: true })); ok(mk(WEAPON.id, { junk: false })); rejected(mk(WEAPON.id, { junk: 1 }), /junk/) })
check('every 0.18 item shape still validates (no new field needed)', () => {
  ok(mk('h_cap', { ilvl: 3 })); ok(mk('c_jerkin', { rarity: 'magic', ilvl: 5, affixes: [{ family: 'lifeInc', side: 'prefix', tier: 1, value: 3 }] }))
})

// ---------- generation ----------
const roll = (o) => G.rollItem({ magicFind: 0, ...o })
check('forceRarity legendary: a legendary with a legal aspect whenever one fits the slot, a rare when none does', () => {
  const r = rng(11), got = []
  while (got.length < 150) { const it = roll({ ilvl: 1 + got.length % 70, slot: T.SLOTS[got.length % 10], kind: 'boss', rng: r, forceRarity: 'legendary' }); if (it) got.push(it) }
  for (const it of got) {
    ok(it); assert.equal(it.rarity, 'legendary'); assert.ok(it.aspect.roll === Math.round(it.aspect.roll * 1000) / 1000 && it.aspect.roll >= 0 && it.aspect.roll <= 1)
  }
  const saved = D.ASPECTS.splice(0)
  try {
    assert.ok(Array.from({ length: 300 }, (_, i) => roll({ ilvl: 30, slot: 'weapon', kind: 'boss', rng: rng(i), forceRarity: 'legendary' })).every((it) => it.rarity === 'rare' && !it.aspect))
    assert.ok(Array.from({ length: 4000 }, (_, i) => roll({ ilvl: 40, slot: T.SLOTS[i % 10], kind: 'boss', rng: rng(i + 9) })).every((it) => it.rarity !== 'legendary'), 'legendary with no aspects')
    D.ASPECTS.push(aspMob)
    const w = Array.from({ length: 100 }, (_, i) => roll({ ilvl: 30, slot: 'weapon', kind: 'boss', rng: rng(i), forceRarity: 'legendary' }))
    const b = Array.from({ length: 100 }, (_, i) => roll({ ilvl: 30, slot: 'boots', kind: 'boss', rng: rng(i), forceRarity: 'legendary' }))
    assert.ok(w.every((it) => it.rarity === 'rare') && b.every((it) => it.rarity === 'legendary' && it.aspect.id === aspMob.id), 'only a fitting aspect counts')
  } finally { D.ASPECTS.length = 0; D.ASPECTS.push(...saved) }
  assert.equal(roll({ ilvl: 30, slot: 'weapon', kind: 'boss', rng: rng(5), forceRarity: 'rare' }).rarity, 'rare')
})
check('legendary is a sub-roll of rare: none below LEGENDARY_MIN_ILVL, about LEGENDARY_CHANCE x (1 + MF/100) above, capped at 0.75', () => {
  const share = (ilvl, magicFind, N = 4000) => {
    let rare = 0, leg = 0
    for (let i = 0; i < N; i++) { const it = roll({ ilvl, slot: 'amulet', kind: 'boss', magicFind, rng: rng(i * 7 + 1) }); if (it?.rarity === 'rare') rare++; else if (it?.rarity === 'legendary') leg++ }
    return { leg, share: leg / (rare + leg) }
  }
  assert.equal(share(P.LEGENDARY_MIN_ILVL - 1, 0).leg, 0)
  const s0 = share(30, 0).share, s1 = share(30, 100).share, s2 = share(30, 900).share
  assert.ok(Math.abs(s0 - P.LEGENDARY_CHANCE.boss) < 0.05, `mf 0: ${s0}`); assert.ok(Math.abs(s1 - Math.min(0.75, 2 * P.LEGENDARY_CHANCE.boss)) < 0.05, `mf 100: ${s1}`)
  assert.ok(s2 > 0.68 && s2 < 0.82, `mf 900 is capped at 0.75: ${s2}`)
})
check('5,000 rolls: sockets never exceed the cap, drops are empty, and the field is omitted at 0', () => {
  const r = rng(3); let socketed = 0, total = 0
  for (let i = 0; i < 5000; i++) {
    const it = roll({ ilvl: 1 + Math.floor(r() * 73), slot: T.SLOTS[Math.floor(r() * 10)], kind: ['foot', 'elite', 'boss'][i % 3], rng: r })
    if (!it) continue
    total++
    ok(it)
    const cap = capOf(D.BASE_BY_ID[it.baseId])
    if (it.sockets !== undefined) { socketed++; assert.ok(it.sockets.length >= 1 && it.sockets.length <= cap, `${it.baseId}: ${it.sockets.length} > ${cap}`); assert.ok(it.sockets.every((x) => x === null)) }
    if (cap === 0) assert.equal(it.sockets, undefined)
  }
  assert.ok(socketed > total * 0.05, `${socketed} of ${total} socketed`)
})
check('socket chance per possible socket follows SOCKET_CHANCE by kill kind', () => {
  for (const kind of ['foot', 'elite', 'boss']) {
    let got = 0, cap = 0
    const r = rng(kind.length * 17)
    for (let i = 0; i < 6000; i++) {
      const it = roll({ ilvl: 40, slot: ['weapon', 'helm', 'chest', 'legs'][i % 4], kind, rng: r })
      if (!it) continue
      cap += capOf(D.BASE_BY_ID[it.baseId]); got += it.sockets?.length ?? 0
    }
    assert.ok(Math.abs(got / cap - P.SOCKET_CHANCE[kind]) < 0.03, `${kind}: ${got / cap} vs ${P.SOCKET_CHANCE[kind]}`)
  }
})
check('tier-8 affixes never appear below ilvl 60, and do appear above on non-ancestral items and families other than dmgInc', () => {
  const r = rng(99); let low = 0, hi = 0, other = 0
  for (let i = 0; i < 20000; i++) {
    const ilvl = i % 2 ? 1 + Math.floor(r() * 59) : 60 + Math.floor(r() * 14)
    const it = roll({ ilvl, slot: T.SLOTS[Math.floor(r() * 10)], kind: 'boss', rng: r })
    if (!it) continue
    ok(it)
    if (it.affixes.some((a) => a.tier === 8)) {
      if (ilvl < 60) low++
      else { hi++; if (it.rarity !== 'ancestral' && it.affixes.some((a) => a.tier === 8 && a.family !== 'dmgInc')) other++ }
    }
  }
  assert.equal(low, 0); assert.ok(hi > 50 && other > 20, `greater items ${hi}, on other families ${other}`)
})
check('base choice weighs 3^tier: the top tier in reach is the most common, lower tiers still turn up', () => {
  const N = 20000, r = rng(21), seen = {}
  for (let i = 0; i < N; i++) { const it = roll({ ilvl: 73, slot: 'helm', kind: 'boss', rng: r, forceRarity: 'normal' }); seen[it.baseId] = (seen[it.baseId] ?? 0) + 1 }
  const pool = D.BASES.filter((b) => b.slot === 'helm'), total = pool.reduce((s, b) => s + 3 ** (b.tier ?? 1), 0)
  for (const b of pool) {
    const want = 3 ** (b.tier ?? 1) / total, got = (seen[b.id] ?? 0) / N
    assert.ok(Math.abs(got - want) < 0.012 + want * 0.2, `${b.id}: ${got.toFixed(4)} vs ${want.toFixed(4)}`)
  }
  assert.ok(pool.filter((b) => (b.tier ?? 1) === 1).every((b) => seen[b.id] > 0), 'a tier-1 base never rolled at ilvl 73')
})
check('rollItem keeps the one-call drop gate and is deterministic in its rng', () => {
  let calls = 0
  assert.equal(G.rollItem({ ilvl: 10, slot: 'helm', kind: 'foot', magicFind: 0, rng: () => (calls++, 0.99) }), null); assert.equal(calls, 1)
  const a = roll({ ilvl: 50, slot: 'chest', kind: 'boss', rng: rng(4) }), b = roll({ ilvl: 50, slot: 'chest', kind: 'boss', rng: rng(4) })
  assert.deepEqual({ ...a, uid: 0 }, { ...b, uid: 0 })
})

// ---------- 0.27 the relic and set log (items/collection.ts): foundUniques holds unique ids and "setId/baseId" ----------
const L = req('src/game/items/collection.ts')
const setPiece = (set = D.SETS[0], b = set.allowedBases[0]) => mk(b, { rarity: 'set', setId: set.id })
check('the log records a unique and a set piece once, seeds from bag, worn and vault, and never a plain item', () => {
  const u = D.UNIQUES[0], s = D.SETS[0]
  const j = { equipped: { helm: setPiece(s, s.allowedBases[1]) }, stash: [mk(u.baseId, { rarity: 'unique', uniqueId: u.id }), mk(WEAPON.id)], gearVault: [setPiece(s, s.allowedBases[0])] }
  L.syncFound(j); L.syncFound(j)
  assert.deepEqual([...j.foundUniques].sort(), [u.id, `${s.id}/${s.allowedBases[0]}`, `${s.id}/${s.allowedBases[1]}`].sort())
  assert.equal(L.wornPieces(j, s.id), 1)
})
check('a uniques-only set lists its uniques, and worn pieces count as stats.ts counts them', () => {
  const c = L.RELIC_SETS.find((x) => x.set.uniquesOnly)
  assert.ok(c.pieces.every((r) => D.UNIQUES.find((u) => u.id === r.key)?.set === c.set.id))
  const [a, b] = c.pieces, ring = mk('r_serpent', { rarity: 'unique', uniqueId: 'm_firstcanoe' })
  assert.equal(L.wornPieces({ equipped: { helm: a.item, chest: b.item } }, c.set.id), 2)
  assert.equal(L.wornPieces({ equipped: { helm: a.item, ring1: ring } }, c.set.id), 2)
  assert.equal(L.wornPieces({ equipped: { ring1: ring } }, c.set.id), 0)
})
check('claiming a War Cache card logs a set piece', () => {
  const piece = setPiece(), j = { cache: [piece], stash: [], inventory: {}, foundUniques: [] }
  assert.ok(F.claimCache(j, 0).ok); assert.deepEqual(j.foundUniques, [L.findKey(piece)])
})
check('every logged key fits the save format, and a save with set keys loads unchanged', () => {
  const keys = [...new Set([...L.RELICS, ...L.RELIC_SETS.flatMap((x) => x.pieces)])].map((r) => r.key)
  assert.equal(new Set(keys).size, keys.length); assert.ok(keys.length <= 400 && keys.every((k) => k.length < 64))
  const back = load({ ...J.fresh(C.defaults), foundUniques: keys })
  assert.deepEqual(back.journey.foundUniques, keys)
})

console.log(`armory-save-check: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
