// 0.19 Armory: stackable kill drops (src/game/items/loot.ts). Usage: node tools/loot-check.cjs
// Seeded rng over 200,000 kills a kind. The data arrays are filled with runtime fixtures, so the rates and gates are proved
// whatever content has landed; the last section empties them and proves a kind with no data drops nothing and draws nothing.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
const ROOT = path.join(__dirname, '..')
const TS_OPTS = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), TS_OPTS).outputText, file)
const req = (rel) => require(path.join(ROOT, rel))
const L = req('src/game/items/loot.ts'), D = req('src/game/items/data.ts'), T = req('src/game/items/types.ts')

let pass = 0, fail = 0
function check(name, fn) {
  try { fn(); pass++ } catch (e) { fail++; console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`) }
}
const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const N = 200000
const within = (obs, p, n = N) => assert.ok(Math.abs(obs - p) <= 5 * Math.sqrt((p * (1 - p)) / n) + 1e-4, `observed ${obs.toFixed(4)}, expected ${p}`)

// Fixtures: 3 gem kinds x 5 grades (reqLevel 1, 12, 24, 38, 52), 2 rites and 2 invocations a tier, 4 manuals
const swap = (arr, rows) => { const old = arr.slice(); arr.length = 0; arr.push(...rows); return old }
const GEM_REQ = [1, 12, 24, 38, 52]
const gemRows = ['jade', 'pearl', 'amber'].flatMap((kind) => GEM_REQ.map((reqLevel, i) => ({ id: `gem_${kind}_${i + 1}`, kind, grade: i + 1, reqLevel })))
const riteRows = [1, 2, 3].flatMap((tier) => [1, 2].map((k) => ({ id: `glyph_r_t${tier}_${k}`, tier })))
const invRows = [1, 2, 3].flatMap((tier) => [1, 2].map((k) => ({ id: `glyph_i_t${tier}_${k}`, tier })))
const manualRows = [1, 2, 3, 4].map((k) => ({ id: `manual_${k}` }))
const saved = [swap(D.GEMS, gemRows), swap(D.RITES, riteRows), swap(D.INVOCATIONS, invRows), swap(D.TEMPER_MANUALS, manualRows)]
const known = new Set([...gemRows, ...riteRows, ...invRows, ...manualRows].map((r) => r.id).concat(T.MATERIAL_IDS))

// One pass of N kills: tallies per id and how many kills dropped each family
function run(kind, level, seed, n = N) {
  const rng = mulberry32(seed), ids = {}, fam = {}, qty = {}
  const FAMS = [['gem', /^gem_/], ['glyph', /^glyph_[ri]_/], ['manual', /^manual_/], ['prism', /^prism$/], ['whetstone', /^whetstone$/], ['essence', /^essence$/], ['mw', /^mw_/], ['ember', /^ember_shard$/]]
  for (let k = 0; k < n; k++) {
    const d = L.rollStackDrops(kind, level, rng)
    for (const [id, c] of Object.entries(d)) {
      ids[id] = (ids[id] ?? 0) + 1
      ;(qty[id] ??= {})[c] = (qty[id][c] ?? 0) + 1
      const f = FAMS.find(([, re]) => re.test(id))
      fam[f ? f[0] : 'unknown'] = (fam[f ? f[0] : 'unknown'] ?? 0) + 1
    }
  }
  return { ids, fam, qty, n }
}
const sum = (ids, re) => Object.entries(ids).filter(([id]) => re.test(id)).reduce((a, [, c]) => a + c, 0)

const RATES = {
  gem: L.GEM_RATE, glyph: L.GLYPH_RATE, manual: L.MANUAL_RATE, prism: L.PRISM_RATE, whetstone: L.WHETSTONE_RATE, essence: L.ESSENCE_RATE, mw: L.MASTERWORK_RATE, ember: L.EMBER_RATE,
}
const SPEC = {
  gem: { foot: 0.04, elite: 0.18, boss: 0.6 }, glyph: { foot: 0.015, elite: 0.09, boss: 0.35 }, manual: { foot: 0.004, elite: 0.04, boss: 0.2 },
  prism: { foot: 0, elite: 0.06, boss: 0.3 }, whetstone: { foot: 0, elite: 0.12, boss: 0.5 }, essence: { foot: 0, elite: 0.05, boss: 0.25 },
  mw: { foot: 0, elite: 0.1, boss: 0.6 }, ember: { foot: 0, elite: 0.008, boss: 0.08 },
}
const runs = {}
for (const kind of ['foot', 'elite', 'boss']) runs[kind] = run(kind, 60, 11 + kind.length)

check('exported rates are the spec numbers', () => {
  for (const [f, rows] of Object.entries(SPEC)) for (const kind of ['foot', 'elite', 'boss']) assert.equal(RATES[f][kind], rows[kind], `${f} ${kind}`)
  assert.equal(L.GEM_GRADE_TOP, 0.6); assert.equal(L.GEM_GRADE_BELOW, 0.3); assert.equal(L.MASTERWORK_TOP, 0.7)
})
for (const kind of ['foot', 'elite', 'boss']) {
  check(`${kind}: each drop family happens at its rate over ${N} kills`, () => {
    for (const f of Object.keys(SPEC)) {
      const obs = (runs[kind].fam[f] ?? 0) / N
      if (SPEC[f][kind] === 0) assert.equal(runs[kind].fam[f] ?? 0, 0, `${f} must not drop from a ${kind}`)
      else within(obs, SPEC[f][kind])
    }
  })
  check(`${kind}: no unknown ids and every count is a positive integer`, () => {
    assert.equal(runs[kind].fam.unknown ?? 0, 0)
    for (const id of Object.keys(runs[kind].ids)) assert.ok(known.has(id), `unknown id ${id}`)
    for (const q of Object.values(runs[kind].qty)) for (const c of Object.keys(q)) assert.ok(Number.isInteger(+c) && +c >= 1)
  })
}
check('whetstone drops 1-3 evenly, a masterwork material 1-2 evenly', () => {
  const w = runs.boss.qty.whetstone, total = Object.values(w).reduce((a, b) => a + b, 0)
  assert.deepEqual(Object.keys(w).sort(), ['1', '2', '3'])
  for (const c of ['1', '2', '3']) within(w[c] / total, 1 / 3, total)
  const m = Object.entries(runs.boss.qty).filter(([id]) => id.startsWith('mw_')).reduce((a, [, q]) => { for (const [c, n] of Object.entries(q)) a[c] = (a[c] ?? 0) + n; return a }, {})
  assert.deepEqual(Object.keys(m).sort(), ['1', '2'])
  within(m['1'] / (m['1'] + m['2']), 0.5, m['1'] + m['2'])
  for (const id of ['prism', 'essence']) assert.deepEqual(Object.keys(runs.boss.qty[id]), ['1'], id)
  for (const k of ['gem', 'glyph', 'manual']) assert.ok(Object.entries(runs.boss.qty).filter(([id]) => id.startsWith(k === 'glyph' ? 'glyph_' : k + '_')).every(([, q]) => Object.keys(q).join() === '1'), k)
})

// Grade gate: highest eligible 60%, one below 30%, any lower 10% (an even pick among the grades under that)
function grades(level, seed) {
  const r = run('boss', level, seed, 120000), g = {}
  for (const [id, c] of Object.entries(r.ids)) if (id.startsWith('gem_')) { const gr = +id.slice(-1); g[gr] = (g[gr] ?? 0) + c }
  return { g, total: sum(r.ids, /^gem_/) }
}
check('gem grade at level 60: 60% grade 5, 30% grade 4, 10% over grades 1-3', () => {
  const { g, total } = grades(60, 3)
  within(g[5] / total, 0.6, total); within(g[4] / total, 0.3, total)
  for (const k of [1, 2, 3]) within(g[k] / total, 0.1 / 3, total)
})
check('gem grade at level 30: only grades whose reqLevel fits (1-3), 60/30/10', () => {
  const { g, total } = grades(30, 4)
  assert.deepEqual(Object.keys(g).sort(), ['1', '2', '3'])
  within(g[3] / total, 0.6, total); within(g[2] / total, 0.3, total); within(g[1] / total, 0.1, total)
})
check('gem grade at level 12: grades 1-2 only, 60/40 (no grade lower than one below exists)', () => {
  const { g, total } = grades(12, 5)
  assert.deepEqual(Object.keys(g).sort(), ['1', '2'])
  within(g[2] / total, 0.6, total); within(g[1] / total, 0.4, total)
})
check('gem grade at level 1: grade 1 only', () => {
  const { g } = grades(1, 6)
  assert.deepEqual(Object.keys(g), ['1'])
})
check('every gem kind drops at a grade', () => {
  const r = run('boss', 60, 8, 60000)
  for (const kind of ['jade', 'pearl', 'amber']) assert.ok(sum(r.ids, new RegExp(`^gem_${kind}_5$`)) > 0, kind)
})

// Glyph tier gate: tier 1 from level 1, tier 2 from 20, tier 3 from 40; half rites, half invocations
function glyphTiers(level, seed) {
  const r = run('boss', level, seed, 100000), t = {}
  let rites = 0, invs = 0
  for (const [id, c] of Object.entries(r.ids)) {
    if (!id.startsWith('glyph_')) continue
    const tier = +id.match(/_t(\d)_/)[1]
    t[tier] = (t[tier] ?? 0) + c
    if (id.startsWith('glyph_r_')) rites += c; else invs += c
  }
  return { t, rites, invs }
}
check('glyph tiers: level 19 tier 1 only, 20 adds tier 2, 40 adds tier 3', () => {
  assert.deepEqual(Object.keys(glyphTiers(19, 21).t), ['1'])
  assert.deepEqual(Object.keys(glyphTiers(20, 22).t).sort(), ['1', '2'])
  assert.deepEqual(Object.keys(glyphTiers(39, 23).t).sort(), ['1', '2'])
  assert.deepEqual(Object.keys(glyphTiers(40, 24).t).sort(), ['1', '2', '3'])
  assert.deepEqual(Object.keys(glyphTiers(1, 25).t), ['1'])
})
check('glyph drops split evenly between rites and invocations, and evenly over the fitting tiers', () => {
  const { t, rites, invs } = glyphTiers(60, 26), total = rites + invs
  within(rites / total, 0.5, total)
  for (const k of [1, 2, 3]) within(t[k] / total, 1 / 3, total)
})

// Masterwork materials: none under level 30; coral 30+, guanin 42+, sunstone 54+; the highest unlocked 70%, else one below
function mw(level, seed) {
  const r = run('boss', level, seed, 100000), m = {}
  for (const [id, c] of Object.entries(r.ids)) if (id.startsWith('mw_')) m[id] = c
  return { m, total: Object.values(m).reduce((a, b) => a + b, 0) }
}
check('masterwork: level 29 none, 30 coral only, 42 guanin 70% / coral 30%, 54 sunstone 70% / guanin 30%', () => {
  assert.deepEqual(mw(29, 31).m, {})
  assert.deepEqual(Object.keys(mw(30, 32).m), ['mw_coral'])
  assert.deepEqual(Object.keys(mw(41, 33).m), ['mw_coral'])
  const a = mw(42, 34); within(a.m.mw_guanin / a.total, 0.7, a.total); within(a.m.mw_coral / a.total, 0.3, a.total); assert.ok(!a.m.mw_sunstone)
  const b = mw(54, 35); within(b.m.mw_sunstone / b.total, 0.7, b.total); within(b.m.mw_guanin / b.total, 0.3, b.total); assert.ok(!b.m.mw_coral)
})
check('manuals drop evenly over every manual', () => {
  const r = run('boss', 60, 36, 150000), total = sum(r.ids, /^manual_/)
  for (const row of manualRows) within(r.ids[row.id] / total, 0.25, total)
})

// Empty data: a kind with nothing to drop drops nothing and does not draw
check('empty gem, glyph and manual data drops none of those and foot kills draw no rng at all', () => {
  const empty = [swap(D.GEMS, []), swap(D.RITES, []), swap(D.INVOCATIONS, []), swap(D.TEMPER_MANUALS, [])]
  try {
    for (const kind of ['foot', 'elite', 'boss']) {
      const r = run(kind, 60, 41, 50000)
      assert.equal((r.fam.gem ?? 0) + (r.fam.glyph ?? 0) + (r.fam.manual ?? 0), 0, kind)
      assert.equal(r.fam.unknown ?? 0, 0)
    }
    let draws = 0
    for (let k = 0; k < 1000; k++) L.rollStackDrops('foot', 60, () => (draws++, 0))
    assert.equal(draws, 0, 'foot kills with empty data must not touch the rng')
    assert.deepEqual(L.rollStackDrops('foot', 60, () => 0), {})
    // materials still drop from elites and bosses
    assert.ok(Object.keys(L.rollStackDrops('boss', 60, () => 0)).length > 0)
  } finally {
    swap(D.GEMS, empty[0]); swap(D.RITES, empty[1]); swap(D.INVOCATIONS, empty[2]); swap(D.TEMPER_MANUALS, empty[3])
  }
})
check('the real data (when present) only drops its own ids', () => {
  swap(D.GEMS, saved[0]); swap(D.RITES, saved[1]); swap(D.INVOCATIONS, saved[2]); swap(D.TEMPER_MANUALS, saved[3])
  const real = new Set([...D.GEMS, ...D.RITES, ...D.INVOCATIONS, ...D.TEMPER_MANUALS].map((r) => r.id).concat(T.MATERIAL_IDS))
  const r = run('boss', 60, 51, 30000)
  for (const id of Object.keys(r.ids)) assert.ok(real.has(id), `unknown id ${id}`)
})

// ---------- 0.24 wave 1: generator checks (ITEMIZATION_SPEC section 12) ----------
const G = req('src/game/items/generate.ts'), S = req('src/game/items/stats.ts'), P = req('src/game/progression.ts'), C = req('src/game/items/craft.ts')
const AF = D.AFFIX_FAMILIES, AFBY = D.AFFIX_FAMILY_BY_ID

check('ember shards: none below level 26, and a foot kill never drops one', () => {
  for (const kind of ['elite', 'boss']) {
    assert.equal(run(kind, 25, 77, 60000).ids.ember_shard ?? 0, 0, kind + ' level 25')
    assert.ok((run(kind, 26, 78, 60000).ids.ember_shard ?? 0) > 0, kind + ' level 26')
  }
  assert.equal(run('foot', 60, 79, 60000).ids.ember_shard ?? 0, 0)
})
check('tier window: ilvl 56 shares are 40/28/18/9/5/2.5/2.5 of 105; ilvl 6 holds two tiers, 40/68 and 28/68', () => {
  const rng = mulberry32(5), t56 = {}, t6 = {}
  for (let i = 0; i < N; i++) { const a = G.pickTier(56, rng); t56[a] = (t56[a] ?? 0) + 1; const b = G.pickTier(6, rng); t6[b] = (t6[b] ?? 0) + 1 }
  const want = { 7: 40, 6: 28, 5: 18, 4: 9, 3: 5, 2: 2.5, 1: 2.5 }
  for (const [t, w] of Object.entries(want)) within((t56[t] ?? 0) / N, w / 105)
  assert.deepEqual(Object.keys(t6).sort(), ['1', '2'])
  within(t6[2] / N, 40 / 68); within(t6[1] / N, 28 / 68)
  assert.deepEqual([...G.TIER_WINDOW], [40, 28, 18, 9, 5]); assert.equal(G.TIER_WINDOW_REST, 2.5)
})
check('a firstTier above the top eligible tier falls back to the top tier', () => assert.equal(G.pickTier(6, () => 0.5, 7), 2))
check('first-family pick shares equal weight over the legal weights (weapon, ilvl 56, wielder school 3)', () => {
  const pool = G.legalFamilies([], 'weapon', 56, 3), total = pool.reduce((s, f) => s + G.familyWeight(f), 0)
  const rng = mulberry32(9), got = {}
  for (let i = 0; i < N; i++) { const f = G.pickFamily(pool, rng).id; got[f] = (got[f] ?? 0) + 1 }
  for (const f of pool) within((got[f.id] ?? 0) / N, G.familyWeight(f) / total)
  assert.ok(pool.every((f) => !f.retired), 'no retired family is legal')
  assert.ok(!pool.some((f) => f.id.startsWith('dmgInc_school') && f.id !== 'dmgInc_school3'), 'only the wielder school line')
})
const rare = (slot, ilvl, seed, school, n = 20000) => {
  const rng = mulberry32(seed), out = []
  for (let i = 0; i < n; i++) { const it = G.rollItem({ ilvl, slot, kind: 'boss', magicFind: 0, rng, forceRarity: 'rare', school }); if (it) out.push(it) }
  return out
}
check('20k rares a slot at ilvl 6, 20, 56, 73: group limits, no retired family, own school line only, minIlvl, validateItem, bq in 0..1', () => {
  const bad = new Set()
  for (const ilvl of [6, 20, 56, 73]) for (const slot of T.SLOTS) {
    const school = ilvl % 7
    for (const it of rare(slot, ilvl, ilvl * 31 + slot.length, school)) {
      const grp = {}
      for (const a of it.affixes) {
        const f = AFBY[a.family]
        if (f.group) grp[f.group] = (grp[f.group] ?? 0) + 1
        if (f.retired || D.RETIRED_FAMILIES?.includes(f.id)) bad.add(`retired ${f.id}`)
        if (/^dmgInc_school\d/.test(f.id) && f.id !== `dmgInc_school${school}`) bad.add(`foreign school line ${f.id}`)
        if ((f.minIlvl ?? 1) > ilvl) bad.add(`${f.id} below minIlvl at ${ilvl}`)
      }
      for (const [g, n] of Object.entries(grp)) if (n > ({ attr: 2, tenet: ilvl < 12 ? 1 : 2 }[g] ?? 1)) bad.add(`group ${g} x${n} on ${slot}@${ilvl}`)
      const v = G.validateItem(it)
      if (!v.ok) bad.add(`validate ${v.reason}`)
      if (!(it.bq >= 0 && it.bq <= 1)) bad.add('bq range')
    }
  }
  assert.deepEqual([...bad], [])
})
check('validateItem refuses a bad bq; sanitizeGear keeps the item and drops the bq', () => {
  const it = rare('weapon', 30, 3, 0, 50)[0]
  for (const bq of [-0.1, 1.5, NaN, 'x']) assert.equal(G.validateItem({ ...it, bq }).ok, false, String(bq))
  assert.equal(G.validateItem({ ...it, bq: undefined }).ok, true)
  const M = req('src/game/items/migrate.ts')
  const out = M.sanitizeGear({ equipped: { weapon: { ...it, bq: 9 } }, gear: [], vault: [] })
  const kept = out.equipped && out.equipped.weapon
  assert.ok(kept && kept.baseId === it.baseId && kept.bq === undefined, 'item kept, bq dropped')
})
check('item power: monotonic in ilvl, rarity, tempers, mw rank and bq; a perfect tier n equals a bottom tier n+1', () => {
  const base = { uid: 'p', baseId: 'w_macana', ilvl: 20, rarity: 'rare', affixes: [], bq: 0.5 }
  const pw = (o) => S.itemPower({ ...base, ...o })
  assert.ok(pw({ ilvl: 21 }) > pw({}))
  for (const [a, b] of [['normal', 'magic'], ['magic', 'rare'], ['rare', 'legendary'], ['legendary', 'set'], ['set', 'unique'], ['unique', 'ancestral']]) assert.ok(pw({ rarity: b }) > pw({ rarity: a }), `${a} < ${b}`)
  assert.ok(pw({ tempers: [1] }) > pw({})); assert.ok(pw({ mw: { rank: 2 } }) > pw({})); assert.ok(pw({ bq: 0.9 }) > pw({ bq: 0.1 }))
  assert.equal(pw({ bq: undefined }), pw({ bq: 0.5 }))
  const fam = AF.find((f) => f.id === 'dmgInc')
  const hi5 = G.valueRange(fam, 5)[1], lo6 = G.valueRange(fam, 6)[0]
  assert.equal(hi5, lo6, 'tier ranges abut')
  const lvl = (tier, value) => S.affixLevel({ family: 'dmgInc', side: fam.side, tier, value })
  assert.ok(Math.abs(lvl(5, hi5) - lvl(6, lo6)) < 1e-9)
})
check('weapon power scales 0.8% an item level and 0.90..1.10 with bq; a missing bq is exactly x1.00', () => {
  const w = (ilvl, bq) => S.weaponPower({ uid: 'x', baseId: 'w_macana', ilvl, rarity: 'normal', affixes: [], bq }, 0)
  const flat = w(1, 0.5)
  assert.ok(Math.abs(w(51, 0.5) / flat - 1.4) < 1e-9)
  assert.ok(Math.abs(w(1, 0) / flat - 0.9) < 1e-9 && Math.abs(w(1, 1) / flat - 1.1) < 1e-9)
  assert.equal(w(1, undefined), flat); assert.equal(S.weaponPower(undefined, 0), flat)
})
const known24 = new Set(['orb_transmute', 'orb_augment', 'orb_alchemy', 'orb_regal', 'orb_exalt', 'orb_chaos', 'orb_annul', 'orb_scour', 'orb_divine', 'orb_ancestral'])
check('currency draws follow CURRENCY_WEIGHT (the Divine orb at AL 20+, no sigil_shard: salvage pays those), and every gate holds', () => {
  const draw = (al, ilvl, seed, n = N) => { const rng = mulberry32(seed), c = {}; for (let i = 0; i < n; i++) { const id = P.pickCurrency(al, ilvl, rng); c[id] = (c[id] ?? 0) + 1 } return c }
  const w = { ...P.CURRENCY_WEIGHT }
  const open = (al, ilvl) => Object.entries(w).filter(([id]) => al >= (P.CURRENCY_MIN_AL[id] ?? 0) && (id !== 'orb_ancestral' || ilvl >= 60))
  for (const [al, ilvl] of [[1, 1], [12, 12], [16, 30], [26, 59], [60, 60], [70, 73]]) {
    const c = draw(al, ilvl, al * 7 + ilvl), rows = open(al, ilvl), tot = rows.reduce((s, [, x]) => s + x, 0)
    for (const id of Object.keys(c)) assert.ok(known24.has(id), id)
    for (const [id, x] of rows) within((c[id] ?? 0) / N, x / tot)
    for (const id of Object.keys(w)) if (!rows.some(([r]) => r === id)) assert.equal(c[id] ?? 0, 0, `${id} drew at AL ${al} ilvl ${ilvl}`)
  }
  const early = draw(11, 70, 4, 50000)
  assert.equal((early.orb_exalt ?? 0) + (early.orb_annul ?? 0) + (early.orb_chaos ?? 0), 0)
  assert.equal(draw(15, 70, 5, 50000).orb_chaos ?? 0, 0)
  assert.equal(draw(70, 59, 6, 50000).orb_ancestral ?? 0, 0)
  assert.equal(draw(19, 70, 7, 50000).orb_divine ?? 0, 0, 'no divine below AL 20'); assert.ok((draw(20, 70, 8, 50000).orb_divine ?? 0) > 0)
})
check('legendary pity: a held counter makes every rare legendary; a forced unique prefers an unseen id', () => {
  assert.equal(C.pityForce({ elite: 0, legendary: 13 }, 'elite', 'A1', 10), undefined)
  const rng = mulberry32(21), pity = { elite: 0, legendary: 14 }
  let leg = 0, plain = 0
  for (let i = 0; i < 4000; i++) { const it = G.rollItem({ ilvl: 12, slot: 'weapon', kind: 'boss', magicFind: 0, rng, pity }); if (it?.rarity === 'legendary') leg++; else if (it?.rarity === 'rare') plain++ }
  assert.ok(leg > 0 && plain === 0, `${leg} legendary, ${plain} plain rares`)
  let leg0 = 0, plain0 = 0
  for (let i = 0; i < 4000; i++) { const it = G.rollItem({ ilvl: 12, slot: 'weapon', kind: 'boss', magicFind: 0, rng, pity: { elite: 0, legendary: 0 } }); if (it?.rarity === 'legendary') leg0++; else if (it?.rarity === 'rare') plain0++ }
  assert.ok(plain0 > 0 && leg0 < plain0, 'without the counter most rares stay plain')
  // every unique but one is seen: a forced unique in any slot is the unseen one, never a repeat (the slot moves when its ids are all seen)
  const all = D.UNIQUES.filter((u) => !u.mythic).map((u) => u.id)
  for (const hold of [all[0], all[Math.floor(all.length / 2)], all[all.length - 1]]) {
    const rng2 = mulberry32(22), seen = all.filter((id) => id !== hold)
    let n = 0
    for (let i = 0; i < 600; i++) { const it = G.rollItem({ ilvl: 73, slot: T.SLOTS[i % T.SLOTS.length], kind: 'boss', magicFind: 0, rng: rng2, forceRarity: 'unique', seen }); if (it) { n++; assert.equal(it.uniqueId, hold, `${it.uniqueId} repeated while ${hold} is unseen`) } }
    assert.ok(n > 300, `${n} forced uniques rolled`)
  }
})

// ---------- 0.24 wave 2: tenets, crafting, brand, salvage (ITEMIZATION_SPEC section 12, items 3, 4, 6, 7, 11) ----------
const M = req('src/game/items/migrate.ts')
const round2 = (x) => Math.round(x * 100) / 100
const jour = (items, inv = {}, extra = {}) => ({ equipped: {}, stash: [...items], inventory: { orb_chaos: 400, orb_divine: 400, orb_exalt: 400, orb_annul: 400, orb_scour: 400, essence: 400, sigil_shard: 400, tidestone: 400, ember_shard: 400, ...inv }, level: 30, pity: { elite: 0, legendary: 0 }, gold: 1e9, gearVersion: 1, weapon: 0, ...extra })
const stashOf = (j, uid) => j.stash.find((i) => i.uid === uid)
let uidN = 0
const freshRare = (ilvl = 40, slot = 'weapon') => { const it = rare(slot, ilvl, 1000 + ++uidN, 0, 1)[0]; return { ...it, uid: `cr${uidN}` } }
const changed = (a, b) => a.affixes.map((x, k) => (JSON.stringify(x) !== JSON.stringify(b.affixes[k]) ? k : -1)).filter((k) => k >= 0)

check('tenets: at most 2 on an item (1 below ilvl 12), never below their first tier or minIlvl, and they do roll', () => {
  const TEN = AF.filter((f) => f.group === 'tenet')
  assert.equal(TEN.length, 14); assert.ok(TEN.every((f) => f.tags.includes('ten') && f.firstTier >= 1 && f.minIlvl >= 1))
  let seen = 0
  const bad = []
  for (const ilvl of [6, 11, 12, 30, 56, 73]) for (const slot of ['weapon', 'gloves', 'helm', 'chest', 'ring1', 'amulet', 'offhand', 'boots', 'legs']) {
    for (const it of rare(slot, ilvl, ilvl * 17 + slot.length, 2, 3000)) {
      const ten = it.affixes.filter((a) => AFBY[a.family].group === 'tenet')
      if (ten.length > (ilvl < 12 ? 1 : 2)) bad.push(`${ten.length} tenets on ${slot}@${ilvl}`)
      for (const a of ten) { seen++; if (a.tier < AFBY[a.family].firstTier) bad.push(`${a.family} tier ${a.tier} < ${AFBY[a.family].firstTier}`); if (AFBY[a.family].minIlvl > ilvl) bad.push(`${a.family}@${ilvl}`) }
    }
  }
  assert.deepEqual(bad.slice(0, 5), []); assert.ok(seen > 200, `${seen} tenets rolled`)
})
check('validateItem and itemOk: each new field passes when sound and is refused (and dropped by sanitizeGear) when bad', () => {
  const it = freshRare(40), fam = it.affixes[0].family
  const good = { cx: { pol: 1, foc: 0, enc: 0, n: 2 }, sealed: fam, brand: { o: 'line', line: 'hunger_reef' }, fav: true }
  for (const [k, v] of Object.entries(good)) assert.equal(G.validateItem({ ...it, [k]: v }).ok, true, `${k} ok`)
  assert.equal(G.validateItem({ ...it, cx: { pol: 0, foc: 0, enc: 0, n: 0, pend: fam } }).ok, true)
  assert.equal(G.validateItem({ ...it, brand: { o: 'overflow' } }).ok, true)
  const bad = { cx: { pol: 9, foc: 0, enc: 0, n: 1 }, sealed: 'no_such_family', brand: { o: 'line', line: 'nope' }, fav: false, uRolls: [0.5] }
  for (const [k, v] of Object.entries(bad)) {
    assert.equal(G.validateItem({ ...it, [k]: v }).ok, false, `${k} bad`)
    const out = M.sanitizeGear({ equipped: { weapon: { ...it, [k]: v } }, gear: [], vault: [] }).equipped.weapon
    assert.ok(out && out.baseId === it.baseId && out[k] === undefined, `${k} dropped, item kept`)
  }
  assert.equal(G.validateItem({ ...it, cx: { pol: 0, foc: 0, enc: 0, n: 0, pend: 'no_such_family' } }).ok, false)
})
check('overflow: a value passes itemOk up to hi x1.10 on an overflowed item, and fails above it or on any other item', () => {
  const it = freshRare(40), a = it.affixes[0], hi = G.valueRange(AFBY[a.family], a.tier)[1]
  const top = Math.floor(hi * 1.1 * 100) / 100, over = round2(hi * 1.1 + 0.05)
  const mk = (value, brand) => ({ ...it, ...(brand ? { brand } : {}), affixes: [{ ...a, value }, ...it.affixes.slice(1)] })
  assert.equal(M.itemOk(mk(top, { o: 'overflow' })), true); assert.equal(M.itemOk(mk(over, { o: 'overflow' })), false)
  assert.equal(M.itemOk(mk(round2(hi + 0.5))), false, 'not branded: the plain maximum holds'); assert.equal(M.itemOk(mk(hi)), true)
})
check('Chaos replaces exactly one unsealed affix with another family and can be worse; the sealed one never changes', () => {
  let worse = 0
  for (let n = 0; n < 300; n++) {
    const it = freshRare(40, n % 2 ? 'weapon' : 'chest'), j = jour([it])
    const sealedFam = it.affixes[n % it.affixes.length].family
    assert.ok(C.sealAffix(j, it.uid, sealedFam).ok)
    const before = stashOf(j, it.uid)
    const r = C.applyOrb(j, it.uid, 'orb_chaos'); assert.ok(r.ok, r.reason)
    const after = stashOf(j, it.uid), diff = changed(before, after)
    assert.equal(diff.length, 1, 'exactly one affix changed'); assert.notEqual(before.affixes[diff[0]].family, sealedFam)
    assert.notEqual(after.affixes[diff[0]].family, before.affixes[diff[0]].family, 'a new family')
    assert.equal(after.sealed, sealedFam); assert.equal(after.affixes.length, before.affixes.length); assert.equal(after.cx.n, (before.cx?.n ?? 0) + 1)
    if (S.affixLevel(after.affixes[diff[0]]) < S.affixLevel(before.affixes[diff[0]])) worse++
  }
  assert.ok(worse > 30, `chaos came out worse ${worse} times in 300`)
})
check('Divine rerolls every unsealed affix value inside its tier and the quality; the sealed value stays', () => {
  const it = freshRare(40), j = jour([it]); C.sealAffix(j, it.uid, it.affixes[0].family)
  const before = stashOf(j, it.uid)
  assert.ok(C.applyOrb(j, it.uid, 'orb_divine').ok)
  const after = stashOf(j, it.uid)
  assert.equal(after.affixes[0].value, before.affixes[0].value, 'sealed')
  after.affixes.forEach((a, k) => { assert.equal(a.tier, before.affixes[k].tier); const [lo, hi] = G.valueRange(AFBY[a.family], a.tier); assert.ok(a.value >= lo - 0.01 && a.value <= hi + 0.01) })
  assert.ok(after.bq >= 0 && after.bq <= 1)
  assert.equal(C.applyOrb(jour([{ ...it, uid: 'nm', rarity: 'normal', affixes: [] }]), 'nm', 'orb_divine').ok, false, 'a normal item refuses')
})
check('Polish never lowers a value and refuses the 9th; Focus and Enchant refuse the 4th', () => {
  const it = freshRare(40), j = jour([it]), fam = it.affixes[0].family
  let last = it.affixes[0].value
  for (let k = 0; k < 8; k++) { assert.ok(C.polishAffix(j, it.uid, fam).ok); const v = stashOf(j, it.uid).affixes[0].value; assert.ok(v >= last, `polish ${k}`); last = v }
  assert.equal(C.polishAffix(j, it.uid, fam).ok, false); assert.equal(stashOf(j, it.uid).cx.pol, 8)
  const p = freshRare(40); assert.equal(C.polishAffix(jour([p], { sigil_shard: 0 }), p.uid, p.affixes[0].family).ok, false, 'no shard')
  const f = freshRare(40), jf = jour([f])
  for (let k = 0; k < 3; k++) assert.ok(C.focusAffix(jf, f.uid, 'off').ok, `focus ${k}`)
  assert.equal(C.focusAffix(jf, f.uid, 'off').ok, false); assert.equal(stashOf(jf, f.uid).cx.foc, 3)
  const e = freshRare(40), je = jour([e])
  for (let k = 0; k < 3; k++) { const r = C.enchantReveal(je, e.uid, stashOf(je, e.uid).affixes[0].family); assert.ok(r.ok, r.reason); assert.ok(C.enchantPick(je, e.uid, 0).ok) }
  assert.equal(C.enchantReveal(je, e.uid, stashOf(je, e.uid).affixes[0].family).ok, false)
})
check('Focus adds an affix of the asked tag; a full item loses an unsealed one of another tag', () => {
  const full = { ...freshRare(40), uid: 'full' }
  const jj = jour([full])
  for (let k = 0; k < 8 && stashOf(jj, 'full').affixes.length < 6; k++) C.applyOrb(jj, 'full', 'orb_exalt')
  const f6 = stashOf(jj, 'full'); assert.equal(f6.affixes.length, 6)
  assert.ok(C.sealAffix(jj, 'full', f6.affixes[0].family).ok)
  const r = C.focusAffix(jj, 'full', 'ten'); assert.ok(r.ok, r.reason)
  const after = stashOf(jj, 'full'); assert.equal(after.affixes.length, 6); assert.equal(after.affixes[0].family, f6.affixes[0].family)
  assert.ok(after.affixes.some((x) => AFBY[x.family].tags.includes('ten')))
  const open = freshRare(40, 'weapon'), jo = jour([open]), n0 = open.affixes.length
  if (n0 < 6) { assert.ok(C.focusAffix(jo, open.uid, 'off').ok); const a = stashOf(jo, open.uid); assert.equal(a.affixes.length, n0 + 1); assert.ok(AFBY[a.affixes[n0].family].tags.includes('off')) }
})
check('Enchant charges before the reveal, shows 3 distinct same-side candidates, and keep leaves the item unchanged', () => {
  const it = freshRare(40), j = jour([it]), fam = it.affixes[0].family, side = it.affixes[0].side
  const cost = Math.ceil((150 + 20 * 40) * 1.6 ** 0)
  const r = C.enchantReveal(j, it.uid, fam); assert.ok(r.ok, r.reason)
  assert.equal(j.inventory.essence, 399); assert.equal(j.gold, 1e9 - cost, 'charged at the reveal'); assert.equal(stashOf(j, it.uid).cx.pend, fam)
  assert.equal(r.candidates.length, 3); assert.equal(new Set(r.candidates.map((c) => c.family)).size, 3)
  for (const c of r.candidates) { assert.equal(c.side, side); assert.notEqual(c.family, fam) }
  assert.equal(C.enchantReveal(j, it.uid, fam).ok, false, 'one offer at a time')
  const before = stashOf(j, it.uid)
  assert.ok(C.enchantPick(j, it.uid, 'keep').ok)
  const after = stashOf(j, it.uid)
  assert.deepEqual(after.affixes, before.affixes); assert.equal(after.cx.pend, undefined); assert.equal(after.cx.enc, 1)
  const r2 = C.enchantReveal(j, it.uid, fam); assert.ok(r2.ok); assert.equal(j.gold, 1e9 - cost - Math.ceil(cost * 1.6))
  assert.ok(C.enchantPick(j, it.uid, 2).ok); assert.deepEqual(stashOf(j, it.uid).affixes[0], r2.candidates[2])
})
check('an open enchant offer blocks every other craft, so a brand or a chaos cannot move the offer (review fix)', () => {
  const it = freshRare(40), j = jour([it]), fam = it.affixes[0].family
  assert.ok(C.enchantReveal(j, it.uid, fam).ok)
  const before = JSON.stringify(stashOf(j, it.uid))
  assert.equal(C.applyOrb(j, it.uid, 'orb_chaos').ok, false); assert.equal(C.brandItem(j, it.uid).ok, false)
  assert.equal(C.polishAffix(j, it.uid, fam).ok, false); assert.equal(C.focusAffix(j, it.uid, 'off').ok, false); assert.equal(C.sealAffix(j, it.uid, fam).ok, false)
  assert.equal(JSON.stringify(stashOf(j, it.uid)), before, 'nothing moved')
  assert.ok(C.enchantPick(j, it.uid, 'keep').ok); assert.ok(C.applyOrb(j, it.uid, 'orb_chaos').ok, 'crafts work again once the offer closes')
})
// Mutation review: these constants were each changed in a scratch copy and no check failed, so each has one assertion now
check('more layer: one class stops at its cap, six classes multiply but stop at MORE_CAP 3.0', () => {
  const e = (cls, value) => ({ cls, source: cls, value }), none = new Set()
  assert.ok(Math.abs(S.moreMult([e('weapon', 90)], none) - 1.4) < 1e-9, 'weapon 90 counts as 40')
  const six = [e('weapon', 40), e('gear', 25), e('set', 20), e('board', 45), e('skill', 12), e('attr', 5)].map((x) => (x.cls === 'skill' ? { ...x, skill: 'sunburst' } : x))
  assert.equal(S.moreMult(six, none, 'sunburst'), 3.0)
})
check('stat caps hold: execute 15 and skillCrit 60 whatever is stacked', () => {
  const agg = S.computeStats({}, { might: 0, grace: 0, lore: 0, resolve: 0 }, 1)
  const r = S.resolveStats(agg, new Set(), [{ stat: 'execute', value: 90 }, { stat: 'skillCrit', value: 90 }])
  assert.equal(r.execute, 15); assert.equal(r.skillCrit, 60)
})
check('Polish and Focus cost grow x1.35 a use, Focus stops at 3, and the craft roll moves with the craft count', () => {
  const it = freshRare(40), j = jour([it]), fam = it.affixes[0].family
  const cost = Math.ceil(C.fee(it) * 1.35)
  const g0 = j.gold; assert.ok(C.polishAffix(j, it.uid, fam).ok); assert.equal(g0 - j.gold, C.fee(it)) // first use: x1
  const g1 = j.gold; assert.ok(C.polishAffix(j, it.uid, fam).ok); assert.equal(g1 - j.gold, cost, 'second use: x1.35')
  const f3 = { ...freshRare(40), uid: 'f3' }, f2 = { ...freshRare(40), uid: 'f2' }
  f3.cx = { pol: 0, foc: 3, enc: 0, n: 3 }; f2.cx = { pol: 0, foc: 2, enc: 0, n: 2 }
  const jf = jour([f3, f2]); assert.equal(C.focusAffix(jf, 'f3', 'off').ok, false, 'a fourth focus'); assert.ok(C.focusAffix(jf, 'f2', 'off').ok, 'the third')
  const seq = (n) => { const r = C.craftRng({ ...it, cx: { pol: 0, foc: 0, enc: 0, n } }); return [r(), r(), r()].join() }
  assert.notEqual(seq(0), seq(1)); assert.equal(seq(1), seq(1))
})
check('a craft is a pure function of the item and its craft count; Annul, Scour and Chaos respect the seal; unsealing is free', () => {
  const it = freshRare(40), a = jour([it]), b = jour([JSON.parse(JSON.stringify(it))])
  assert.ok(C.applyOrb(a, it.uid, 'orb_chaos').ok && C.applyOrb(b, it.uid, 'orb_chaos').ok)
  assert.deepEqual(stashOf(a, it.uid), stashOf(b, it.uid))
  const one = { ...freshRare(40), uid: 'one' }; one.affixes = one.affixes.slice(0, 1)
  const j = jour([one]); C.sealAffix(j, 'one', one.affixes[0].family)
  assert.equal(C.applyOrb(j, 'one', 'orb_annul').ok, false, 'annul on the only (sealed) affix'); assert.equal(C.applyOrb(j, 'one', 'orb_scour').ok, false, 'scour a sealed item')
  assert.equal(C.applyOrb(j, 'one', 'orb_chaos').ok, false, 'every affix sealed')
  const gold = j.gold; assert.ok(C.sealAffix(j, 'one', null).ok); assert.equal(stashOf(j, 'one').sealed, undefined); assert.equal(j.gold, gold, 'free')
  assert.ok(C.sealAffix(j, 'one', one.affixes[0].family).ok); assert.equal(C.sealAffix(j, 'one', one.affixes[0].family).ok, false, 'one sealed affix')
})
check('fees: ceil((20 + 6 ilvl) x rarity row), Mythic x4; crafts charge them and refuse without the gold', () => {
  assert.equal(C.fee({ ilvl: 40, rarity: 'rare' }), Math.ceil(260 * 1.5)); assert.equal(C.fee({ ilvl: 10, rarity: 'normal' }), 40)
  const it = freshRare(40), j = jour([it], {}, { gold: C.fee(it) - 1 })
  assert.equal(C.applyOrb(j, it.uid, 'orb_chaos').ok, false); assert.equal(j.inventory.orb_chaos, 400, 'nothing taken on a refusal')
  j.gold = C.fee(it); assert.ok(C.applyOrb(j, it.uid, 'orb_chaos').ok); assert.equal(j.gold, 0)
})
check('Ember Brand: outcomes over 100k rolls are 30/20/20/20/10; a branded item refuses every craft but keeps lock, junk and favourite; a Mythic refuses', () => {
  const rng = mulberry32(99), c = {}
  for (let i = 0; i < 100000; i++) { const o = C.brandOutcome(rng); c[o] = (c[o] ?? 0) + 1 }
  for (const [o, p] of [['line', 0.3], ['socket', 0.2], ['overflow', 0.2], ['scar', 0.2], ['ash', 0.1]]) within(c[o] / 100000, p, 100000)
  const seen = new Set()
  for (let n = 0; n < 200 && seen.size < 5; n++) {
    const it = freshRare(40), j = jour([it]), r = C.brandItem(j, it.uid)
    assert.ok(r.ok, r.reason); const b = stashOf(j, it.uid); assert.equal(b.brand.o, r.outcome); assert.ok(G.validateItem(b).ok, r.outcome)
    const first = !seen.has(r.outcome); seen.add(r.outcome)
    if (r.outcome === 'scar') assert.equal(b.affixes.length, it.affixes.length - 1)
    if (r.outcome === 'overflow') assert.ok(b.affixes.every((a, k) => Math.abs(a.value - round2(it.affixes[k].value * 1.1)) < 0.011))
    if (r.outcome === 'line') assert.ok(D.EMBER_LINE_BY_ID[b.brand.line])
    if (first) {
      const fam = b.affixes[0]?.family ?? 'x'
      for (const orb of ['orb_chaos', 'orb_divine', 'orb_exalt', 'orb_annul', 'orb_scour']) assert.equal(C.applyOrb(j, it.uid, orb).ok, false, orb)
      assert.equal(C.polishAffix(j, it.uid, fam).ok, false); assert.equal(C.focusAffix(j, it.uid, 'off').ok, false)
      assert.equal(C.enchantReveal(j, it.uid, fam).ok, false); assert.equal(C.sealAffix(j, it.uid, fam).ok, false)
      assert.equal(C.brandItem(j, it.uid).ok, false, 'once'); assert.ok(C.toggleLock(j, it.uid).ok)
    }
  }
  assert.equal(seen.size, 5, 'all five outcomes reached')
  const my = D.UNIQUES.find((u) => u.mythic) ?? (() => { const u = { ...D.UNIQUES[0], id: 't_fixture_mythic', mythic: true }; D.UNIQUE_BY_ID[u.id] = u; return u })() // no Mythic is authored yet: a fixture stands in
  const mj = jour([{ uid: 'my', baseId: my.baseId, ilvl: 60, rarity: 'unique', uniqueId: my.id, affixes: [] }])
  assert.equal(C.brandItem(mj, 'my').ok, false); assert.equal(C.fee({ ilvl: 60, rarity: 'unique', uniqueId: my.id }), Math.ceil(380 * 4))
})
check('salvage: a found item pays a bonus (rare 20% an orb, legendary essence and 35% a whetstone, set or unique 2 shards, ancestral a Divine orb); a crafted one pays none', () => {
  const mk = (rarity, i, cx) => ({ uid: `s${rarity}${i}`, baseId: 'w_macana', ilvl: 30, rarity, affixes: [], ...(cx ? { cx } : {}) })
  let orb = 0, wh = 0, crafted = 0
  const R = 6000, j = jour([])
  for (let i = 0; i < R; i++) j.stash.push(mk('rare', i), mk('legendary', i), mk('rare', i + R, { pol: 0, foc: 0, enc: 0, n: 1 }))
  for (let i = 0; i < R; i++) {
    const r = C.salvageItem(j, `srare${i}`); assert.equal(r.tidestones, D.SALVAGE_TIDESTONES.rare)
    if (Object.keys(r.bonus).length) { orb++; assert.equal(Object.values(r.bonus)[0], 1); assert.ok(D.ORBS.some((o) => o.id === Object.keys(r.bonus)[0])) }
    const l = C.salvageItem(j, `slegendary${i}`); assert.equal(l.bonus.essence, 1); if (l.bonus.whetstone) wh++
    const c = C.salvageItem(j, `srare${i + R}`); if (Object.keys(c.bonus).length) crafted++
  }
  within(orb / R, 0.2, R); within(wh / R, 0.35, R); assert.equal(crafted, 0, 'cx.n > 0 pays no bonus')
  const j2 = jour([mk('set', 0), mk('unique', 0), mk('ancestral', 0), mk('magic', 0)], { sigil_shard: 0, orb_divine: 0, tidestone: 0 })
  C.salvageItem(j2, 'sset0'); C.salvageItem(j2, 'sunique0'); assert.equal(j2.inventory.sigil_shard, 4)
  C.salvageItem(j2, 'sancestral0'); assert.equal(j2.inventory.orb_divine, 1); assert.deepEqual(C.salvageItem(j2, 'smagic0').bonus, {})
  assert.equal(C.salvageItem(j2, 'smagic0'), null, 'gone')
  const first = C.salvageItem(jour([mk('rare', 7)]), 'srare7')
  assert.deepEqual(C.salvageItem(jour([mk('rare', 7)]), 'srare7'), first, 'the default roll is seeded by the item')
})
check('tenets: two copies give the higher roll only; bridges never read another bridge\'s output and add up independently', () => {
  const TEN = AF.filter((f) => f.group === 'tenet'), bridges = TEN.filter((f) => f.bridge)
  for (const b of bridges) assert.ok(!bridges.some((o) => o.bridge.to === b.bridge.from), `${b.id} reads another bridge's output`)
  const ti = (base, fam, value, uid) => ({ uid, baseId: base, ilvl: 60, rarity: 'rare', affixes: [{ family: fam, side: AFBY[fam].side, tier: 7, value }] })
  const calc = (eq) => S.computeStats(eq, { might: 200, grace: 0, lore: 200, resolve: 0 }, 1)
  const bare = { uid: 'e', baseId: 'h_cap', ilvl: 60, rarity: 'normal', affixes: [] }
  const one = calc({ chest: ti('c_jerkin', 't_thornsArmor', 5, 'a'), helm: bare }), two = calc({ chest: ti('c_jerkin', 't_thornsArmor', 5, 'a'), helm: ti('h_cap', 't_thornsArmor', 3, 'b') })
  assert.ok(one.stats.thorns > 0); assert.ok(Math.abs(two.stats.thorns - one.stats.thorns) < 1e-6, 'the lower copy adds nothing')
  assert.equal(two.tenets.filter((t) => t.active).length, 1); assert.equal(two.tenets.filter((t) => !t.active).length, 1)
  const swapped = calc({ chest: ti('c_jerkin', 't_thornsArmor', 3, 'a'), helm: ti('h_cap', 't_thornsArmor', 5, 'b') })
  assert.ok(Math.abs(swapped.stats.thorns - one.stats.thorns) < 1e-6, 'the higher roll wins in either slot')
  const sk = calc({ helm: ti('h_cap', 't_spiritSkill', 4, 'c'), chest: ti('c_jerkin', 't_armorSkill', 4, 'd') })
  const bareChest = { uid: 'f', baseId: 'c_jerkin', ilvl: 60, rarity: 'normal', affixes: [] }
  const alone1 = calc({ helm: ti('h_cap', 't_spiritSkill', 4, 'c'), chest: bareChest }), alone2 = calc({ chest: ti('c_jerkin', 't_armorSkill', 4, 'd'), helm: bare }), plain = calc({ chest: bareChest, helm: bare })
  const d = (x) => x.stats.skillDmg - plain.stats.skillDmg
  assert.ok(d(alone1) > 0 && d(alone2) > 0 && Math.abs(d(sk) - d(alone1) - d(alone2)) < 0.02, 'two bridges into one stat add what each makes alone')
})
check('a Mythic drops only from a boss in band E3 at ilvl 60+; each pity counter resets on its own target', () => {
  const rng = mulberry32(12)
  for (const kind of ['foot', 'elite', 'boss'])
    for (const band of ['P', 'A1', 'A4', 'E1', 'E2', 'E3'])
      for (const ilvl of [30, 59, 60, 73]) {
        const allowed = kind === 'boss' && band === 'E3' && ilvl >= 60
        const weight = P.rarityWeights(kind, 300, ilvl, band).mythic
        assert.equal(weight > 0, allowed, `${kind} ${band} ${ilvl}`)
        if (!allowed) for (let i = 0; i < 300; i++) assert.notEqual(G.rollRarity(kind, 300, ilvl, 'weapon', rng, undefined, band), 'mythic')
        const held = { elite: 999, legendary: 999, set: 999, ancestral: 999, mythic: 999 }
        assert.equal(C.pityForce(held, kind, band, ilvl) === 'mythic', allowed, `forced ${kind} ${band} ${ilvl}`)
      }
  const myth = D.UNIQUES.find((u) => u.mythic)
  const drop = (rarity, uniqueId) => ({ uid: 'p', baseId: 'w_macana', ilvl: 73, rarity, affixes: [], ...(uniqueId ? { uniqueId } : {}) })
  for (const [field, hit] of [['legendary', drop('legendary')], ['elite', drop('unique', 'feintmaster_sabre')], ['set', drop('set')], ['ancestral', drop('ancestral')], ['mythic', drop('unique', myth.id)]]) {
    const j = { pity: { elite: 5, legendary: 5, set: 5, ancestral: 5, mythic: 5 }, foundUniques: [] }
    C.recordDrop(j, 'boss', hit, 'E3', 73)
    assert.equal(j.pity[field], 0, field)
  }
})

check('pity thresholds are the spec table: each counter forces at its number and not one kill before', () => {
  const at = (held, band, ilvl) => C.pityForce({ elite: 0, ...held }, 'boss', band, ilvl)
  for (const [band, g] of [['P', 0], ['A4', 0], ['E1', 1], ['E2', 2], ['E3', 2]]) {
    for (const [key, rarity, n] of [['elite', 'unique', [110, 160, 220][g]], ['set', 'set', [90, 140, 140][g]]]) {
      assert.equal(at({ [key]: n - 1 }, band, 59), undefined, `${rarity} ${band} ${n - 1}`)
      assert.equal(at({ [key]: n }, band, 59), rarity, `${rarity} ${band} ${n}`)
    }
  }
  assert.deepEqual([at({ ancestral: 9 }, 'E3', 60), at({ ancestral: 10 }, 'E3', 60)], [undefined, 'ancestral'])
  assert.deepEqual([at({ mythic: 59 }, 'E3', 60), at({ mythic: 60 }, 'E3', 60)], [undefined, 'mythic'])
  assert.deepEqual([...P.PITY.legendary], [14, 20, 20], 'the rare-to-legendary counter')
})

// 0.26: weapons lean to the school in hand, and crafting never turns bought goods into profit
check('weapon drops: the school in hand weighs x4 against each other school, and every school still drops', () => {
  const G = req('src/game/items/generate.ts'), { BASE_BY_ID } = req('src/game/items/index.ts')
  const share = (school, rarity) => {
    const rng = mulberry32(99), n = {}
    for (let i = 0; i < 6000; i++) {
      const s = BASE_BY_ID[G.rollItem({ ilvl: 40, slot: 'weapon', kind: 'boss', magicFind: 0, rng, sure: true, forceRarity: rarity, school }).baseId].weaponSchool
      n[s] = (n[s] ?? 0) + 1
    }
    return n
  }
  const flat = share(undefined, 'rare'), lean = share(3, 'rare')
  assert.equal(Object.keys(lean).length, 7, 'every school still drops')
  assert.ok(lean[3] > flat[3] * 2, `school 3: ${flat[3]} unweighted, ${lean[3]} in hand`)
  for (const s of [0, 1, 2, 4, 5, 6]) assert.ok(lean[3] > lean[s] * 2.5, `school 3 ${lean[3]} against ${s} ${lean[s]}`)
})
check('recipes: every part exists and no charm sells for more than its makings cost at a trader; the bone key is never sold', () => {
  const { items, recipes } = req('src/game/catalog.ts')
  for (const { result, cost } of recipes) {
    let paid = 0
    for (const [id, n] of Object.entries(cost)) {
      assert.ok(items[id] && n > 0, `${result}: ${id}`)
      paid += (items[id].buy || Infinity) * n
    }
    assert.ok(items[result].sell < paid, `${result} sells ${items[result].sell}, costs ${paid}`)
  }
  assert.deepEqual([items.bone_key.kind, items.bone_key.buy, items.bone_key.sell], ['Relic', 0, 0])
})

// ---------- 0.27 ground loot: ship plunder and the no-loss rule ----------
{
  const { Simulation, GROUND_TTL_S } = req('src/game/simulation.ts'), { expedition, fresh } = req('src/game/journey.ts')
  const { defaults } = req('src/game/catalog.ts'), { STASH_MAX } = req('src/game/items/migrate.ts')
  const input = () => ({ x: 0, z: 0, spin: 0, pitch: 0, wheel: 0, equip: -1, keys: new Set(), holding: () => false, hit: () => false, lifted: () => false, up() {}, reset() {}, clean() {} })
  const make = () => {
    const s = new Simulation(expedition({ ...defaults, binds: { ...defaults.binds } }, 0, false, fresh(defaults)), input(), () => {})
    s.paused = false
    s.groundItems.length = 0
    s.j.stash.length = 0
    return s
  }
  let uid = 0
  const piece = (rarity) => ({ uid: `g${++uid}`, baseId: 'w_macana', ilvl: 10, rarity, affixes: [] })
  const lay = (s, rarity, far = 20, age = 0) => { const g = { item: piece(rarity), x: s.j.x + far, z: s.j.z, age }; s.groundItems.push(g); return g }
  const fill = (s) => { while (s.j.stash.length < STASH_MAX) s.j.stash.push(piece('normal')) }
  const has = (s, g) => s.j.stash.some((i) => i.uid === g.item.uid)

  check('an expired drop goes to the pack; a full pack keeps it on the ground, the filter salvages it, and legendary stays', () => {
    const s = make(), a = lay(s, 'rare', 20, GROUND_TTL_S)
    s.pickUp(0.1)
    assert.ok(has(s, a) && !s.groundItems.length, 'kept in the pack')
    fill(s)
    const b = lay(s, 'rare', 20, GROUND_TTL_S), keep = lay(s, 'legendary', 20, GROUND_TTL_S), stones = s.j.inventory.tidestone ?? 0
    s.pickUp(0.1)
    assert.deepEqual(s.groundItems, [b, keep], 'both wait for room')
    b.x = s.j.x + 200
    s.pickUp(0.1)
    assert.ok(!has(s, b) && s.j.inventory.tidestone > stones && s.j.stash.length === STASH_MAX, 'left far behind: salvaged')
    assert.deepEqual(s.groundItems, [keep])
    s.j.stash.length = 0
    s.j.lootFilter = 'legendary'
    const c = lay(s, 'magic', 20, GROUND_TTL_S), before = s.j.inventory.tidestone
    s.pickUp(0.1)
    assert.ok(!has(s, c) && s.j.inventory.tidestone > before, 'the filter means salvage, not the pack')
  })
  check('overflow and left-behind drops are never dropped on the floor', () => {
    const s = make(), all = []
    for (let i = 0; i < 46; i++) all.push(lay(s, 'normal', 20))
    s.pickUp(0.1)
    assert.ok(s.groundItems.length === 40 && all.filter((g) => has(s, g)).length === 6, `${s.groundItems.length} lie, ${s.j.stash.length} packed`)
    for (const g of s.groundItems) g.x = s.j.x + 200
    s.pickUp(0.1)
    assert.ok(!s.groundItems.length && all.every((g) => has(s, g)), 'all carried along')
  })
  check('a new drop is seen to land before walking takes it, and a plate click reaches 9 m', () => {
    const s = make(), near = lay(s, 'normal', 1), far = lay(s, 'normal', 8), out = lay(s, 'normal', 30)
    s.pickUp(0.1)
    assert.equal(s.groundItems.length, 3)
    assert.ok(s.takeLoot(far.item.uid) && has(s, far))
    assert.ok(!s.takeLoot(out.item.uid) && !has(s, out))
    s.time += 3
    s.pickUp(0.1)
    assert.ok(has(s, near))
  })
  check('every drop on the ground is there again after a reload', () => {
    const s = make()
    for (let i = 0; i < 30; i++) lay(s, 'normal', 20)
    s.store()
    assert.equal(s.j.left.length, 30)
    const cap = /j\.left\.length <= (\d+)/.exec(fs.readFileSync(path.join(ROOT, 'src/game/journey.ts'), 'utf8'))
    assert.ok(cap && +cap[1] >= 40, 'journey.ts accepts as many ground drops as the simulation keeps')
  })
  check('a sunk ship spills gear where it went down, taken from the deck within 16 m', () => {
    const s = make(), hull = { x: s.j.x + 10, z: s.j.z, name: 'Corsair sloop', boat: true, boss: false, level: 5, hp: 0 }
    s.combat.rng = () => 0
    const gems = () => Object.entries(s.j.inventory).filter(([id]) => /^(gem_|orb_)/.test(id)).reduce((n, [, c]) => n + c, 0), before = gems()
    s.combat.plunder(hull, 0)
    assert.ok(s.groundItems.length >= 1 && gems() > before, 'gear, a gem and an orb')
    const g = s.groundItems[0]
    assert.ok(Math.hypot(g.x - hull.x, g.z - hull.z) < 2)
    g.born = -99
    s.pickUp(0.1)
    assert.equal(s.groundItems.length, 1, 'on foot 10 m is out of reach')
    Object.defineProperty(s, 'sailing', { get: () => true })
    s.pickUp(0.1)
    assert.ok(has(s, g))
  })
}

console.log(`loot-check: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
