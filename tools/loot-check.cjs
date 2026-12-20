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
  const FAMS = [['gem', /^gem_/], ['glyph', /^glyph_[ri]_/], ['manual', /^manual_/], ['prism', /^prism$/], ['whetstone', /^whetstone$/], ['essence', /^essence$/], ['mw', /^mw_/]]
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
  gem: L.GEM_RATE, glyph: L.GLYPH_RATE, manual: L.MANUAL_RATE, prism: L.PRISM_RATE, whetstone: L.WHETSTONE_RATE, essence: L.ESSENCE_RATE, mw: L.MASTERWORK_RATE,
}
const SPEC = {
  gem: { foot: 0.04, elite: 0.18, boss: 0.6 }, glyph: { foot: 0.015, elite: 0.09, boss: 0.35 }, manual: { foot: 0.004, elite: 0.04, boss: 0.2 },
  prism: { foot: 0, elite: 0.06, boss: 0.3 }, whetstone: { foot: 0, elite: 0.12, boss: 0.5 }, essence: { foot: 0, elite: 0.05, boss: 0.25 },
  mw: { foot: 0, elite: 0.1, boss: 0.6 },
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

console.log(`loot-check: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
