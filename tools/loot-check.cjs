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

console.log(`loot-check: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
