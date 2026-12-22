// SPEC2 §11 progression, item-data and balance checks (T0). Usage: node tools/progression-check.cjs [--mutate=xp-l10|strike-l1|weapon-scale|k-gear]
// Exit 0: every assertion that is not PENDING passes. PENDING lines name the track that must land first.
// Mutant runs: exit 1 = mutant killed (expected), 2 = mutant survived, 3 = mutation pattern missing.
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module')
const ts = require('typescript'), assert = require('node:assert/strict')

const ROOT = path.join(__dirname, '..')
const TS_OPTS = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), TS_OPTS).outputText, file)
const abs = (rel) => path.join(ROOT, rel)
const read = (rel) => fs.readFileSync(abs(rel), 'utf8')
// Compiles a .ts file, optionally from an in-memory source override (mutation runs; nothing is written to disk).
function loadTs(rel, source) {
  const file = abs(rel)
  const mod = new Module(file, module)
  mod.filename = file
  mod.paths = Module._nodeModulePaths(path.dirname(file))
  mod._compile(ts.transpileModule(source ?? read(rel), TS_OPTS).outputText, file)
  return mod.exports
}

// Each mutant substitutes one exact line of progression.ts. killedBy names the assertion that must fail.
const MUTANTS = {
  'xp-l10': { from: '120 + (level - 1) * 95', to: '120 + (level - 1) * 150', killedBy: 'cumXp(10) is 4500' },
  'strike-l1': { from: 'export const REFERENCE_POWER = 42 as const', to: 'export const REFERENCE_POWER = 41 as const', killedBy: 'REFERENCE_POWER is the Macana power' },
  'weapon-scale': { from: 'export const WEAPON_ILVL_SCALE = 0.008 as const', to: 'export const WEAPON_ILVL_SCALE = 0.05 as const', killedBy: 'expectedStrike(al) is the 023 formula' },
  'k-gear': { from: 'export const K_GEAR = 0.93 as const', to: 'export const K_GEAR = 1 as const', killedBy: 'expectedStrike(1) is 42' },
}
const mutateArg = process.argv.find((a) => a.startsWith('--mutate='))?.slice('--mutate='.length)
let P
if (mutateArg) {
  const mut = MUTANTS[mutateArg]
  if (!mut) { console.error(`unknown mutant: ${mutateArg}`); process.exit(3) }
  const src = read('src/game/progression.ts')
  const hits = src.split(mut.from).length - 1
  if (hits !== 1) { console.error(`MUTANT PATTERN FOUND ${hits} TIMES (need 1): ${mutateArg}`); process.exit(3) }
  P = loadTs('src/game/progression.ts', src.replace(mut.from, mut.to))
} else {
  P = require(abs('src/game/progression.ts'))
}
const D = require(abs('src/game/items/data.ts'))
const T = require(abs('src/game/items/types.ts'))
const catalog = require(abs('src/game/catalog.ts'))

const passed = [], failed = [], pending = [], report = []
function check(name, fn) {
  try { fn(); passed.push(name) } catch (e) { failed.push(`${name}: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`) }
}
function checkWhenLanded(name, landed, waitsFor, fn) {
  if (landed) check(name, fn)
  else pending.push(`${name} [PENDING: waits for ${waitsFor}]`)
}
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `expected ${b} ± ${eps}, got ${a}`)
const ELITE = new Set(['Halberdier', 'Ironclad', 'Alchemist', 'Sentinel', 'Montantero', 'Old Tusker', 'American crocodile', 'Jaguar', 'Giant crab', 'Tiburón', 'Pulpo']) // SPEC2 §5.2 elite kinds; 0.18 bestiary elites
const ALS = [26, 41, 56, 70]
const LIVE_ACT_SUMS = [60, 825, 1415, 1770, 1300] // missions.ts liveXp per act (verified by parse, SPEC2 C2)
const AL_SEQUENCE = [1, 1, 3, 4, 4, 5, 5, 6, 7, 8, 8, 8, 9, 10, 11, 11, 12, 13, 14, 14, 15, 16, 17, 18, 19, 19, 20, 21, 21, 22, 22, 23, 23, 25, 25] // SPEC2 §3.3
const exists = (rel) => fs.existsSync(abs(rel))
const srcOf = (rel) => (exists(rel) ? read(rel) : '')

// ---------- §11.1 XP, levels, missions ----------
check('xpToNext(1) is 120 and xpToNext(29) is 2780', () => { assert.equal(P.xpToNext(1), 120); assert.equal(P.xpToNext(29), 2780) })
check('xpToNext(30) is 2875 (curve switches at L30)', () => assert.equal(P.xpToNext(30), 2875))
check('cumXp(10) is 4500 and within 15% of 4500', () => { assert.equal(P.cumXp(10), 4500); near(P.cumXp(10) / 4500, 1, 0.15) })
check('cumXp matches tables.json at L5, L20, L50, L60', () => {
  assert.equal(P.cumXp(5), 1050); assert.equal(P.cumXp(20), 18525); assert.equal(P.cumXp(50), 127663); assert.equal(P.cumXp(60), 203294)
})
check('feeding 1e6 XP gives level 60, never 61', () => assert.equal(P.levelForXp(1e6), 60))
check('levelForXp boundary: cumXp(60) is level 60, one XP less is 59', () => {
  assert.equal(P.levelForXp(P.cumXp(60)), 60); assert.equal(P.levelForXp(P.cumXp(60) - 1), 59)
})
check('xpToNext(60) is Infinity and does not throw', () => assert.equal(P.xpToNext(60), Infinity))
check('overlevelMult bands: d<=3 1, d<=6 0.5, else 0.1', () => {
  // d = level - al: d<=3 -> 1, d 4..6 -> 0.5, d>=7 -> 0.1 (SPEC2 3.5)
  assert.equal(P.overlevelMult(10, 7), 1); assert.equal(P.overlevelMult(10, 6), 0.5); assert.equal(P.overlevelMult(10, 5), 0.5); assert.equal(P.overlevelMult(10, 3), 0.1); assert.equal(P.overlevelMult(10, 2), 0.1)
})
check('killXp floors and coefficients match tables.json killXp', () => {
  assert.equal(P.killXp(1, 'foot'), 30); assert.equal(P.killXp(10, 'foot'), 72); assert.equal(P.killXp(10, 'boat'), 132)
  assert.equal(P.killXp(10, 'boss'), 168); assert.equal(P.killXp(70, 'boss'), 1008)
})
check('mission table has 35 rows', () => assert.equal(P.MISSION_TABLE.length, 35))
check('live act sums are 60/825/1415/1770/1300 (total 5370)', () => {
  const sums = [0, 1, 2, 3, 4].map((a) => P.MISSION_TABLE.filter((m) => m.act === a).reduce((s, m) => s + m.liveXp, 0))
  assert.deepEqual(sums, LIVE_ACT_SUMS)
})
// Lead C2: the multiplier is the one tuning knob (was 4: campaign end L24, under the L25-30 target; 5 ends at L26, see progression-sim)
check('budgetXp is liveXp x MISSION_XP_MULT (5) on every mission', () => {
  assert.equal(P.MISSION_XP_MULT, 5)
  for (const m of P.MISSION_TABLE) assert.equal(m.budgetXp, m.liveXp * 5, m.id)
})
check('missionBudgetTotal is 26850 and ACT_BUDGET equals 5 x live act sums', () => {
  assert.equal(P.missionBudgetTotal, 26850)
  LIVE_ACT_SUMS.forEach((s, a) => assert.equal(P.ACT_BUDGET[a], 5 * s, `act ${a}`))
})
check('mission AL sequence matches SPEC2 3.3 (P-1 and P-2 forced to 1)', () => {
  assert.deepEqual(P.MISSION_TABLE.map((m) => m.al), AL_SEQUENCE)
  assert.equal(P.missionAl('P-1'), 1); assert.equal(P.missionAl('P-2'), 1)
  assert.throws(() => P.missionAl('no-such-mission'))
})
check('storyMult per act is 1, 1, 1.25, 1.5, 1.75', () => assert.deepEqual([0, 1, 2, 3, 4].map((a) => P.storyMult(a)), [1, 1, 1.25, 1.5, 1.75]))

// ---------- §11.2 day one, Tide tiers, bands ----------
const macana = catalog.weapons[1]
check('day one: Macana strike at L1 with no gear is 42', () => assert.equal(P.strikeBase(macana.power, 1), 42))
check('REFERENCE_POWER is the Macana power', () => assert.equal(P.REFERENCE_POWER, macana.power))
check('strike term at L2 is 42 x 1.075 (level term live, not zero)', () => near(P.strikeBase(macana.power, 2), 45.15, 1e-9))
// 0.24: the foes follow the weapon. expectedStrike = the 023 formula x W(al) x (1 + K_GEAR g) / (1 + g), W(al) = 1 + 0.008 (al - 1), K_GEAR 0.93.
// The constants are written out here on purpose: the weapon-scale and k-gear mutants change progression.ts, not this file.
check('expectedStrike(1) is 42 x (1 + 0.93 dmgInc(1)/100)', () => near(P.expectedStrike(1), 42 * (1 + (0.93 * P.EXPECTED_GEAR_DMG_INC[0]) / 100), 1e-9))
check('expectedStrike(al) is the 023 formula x W(al) x (1 + 0.93 g)/(1 + g) at AL 1, 26, 41, 56, 70', () => {
  for (const al of [1, 26, 41, 56, 70]) {
    const g = P.EXPECTED_GEAR_DMG_INC[al - 1] / 100
    const old = P.strikeBase(42, Math.min(al, 60)) * (1 + g)
    near(P.expectedStrike(al), (old * (1 + 0.008 * (al - 1)) * (1 + 0.93 * g)) / (1 + g), 1e-9)
  }
})
check('K_GEAR is 0.93 and WEAPON_ILVL_SCALE is 0.008', () => { assert.equal(P.K_GEAR, 0.93); assert.equal(P.WEAPON_ILVL_SCALE, 0.008) })
check('expectedMaxHp(al) reads K_GEAR x the life table', () => {
  for (const al of [1, 26, 70]) near(P.expectedMaxHp(al), (120 + (Math.min(al, 60) - 1) * 18 + P.courtsAt(al) * 20) * (1 + (0.93 * P.EXPECTED_GEAR_LIFE_INC[al - 1]) / 100), 1e-6)
})
check('Raider at AL 1: foeHp 70 and foePower 11 (live stats)', () => { assert.equal(P.foeHp(70, 'foot', 1), 70); assert.equal(P.foePower(11, 1), 11) })
check('Tide tier base AL is 1/26/41/56', () => assert.deepEqual(P.TIDE_TIERS.map((t) => t.base), [1, 26, 41, 56]))
check('AL(T1, site 0, depth 0) is 26', () => assert.equal(P.expeditionAl(1, 0, 0), 26))
check('AL(T3, site 7, depth 9) is 70 (cap)', () => assert.equal(P.expeditionAl(3, 7, 9), 70))
check('TTK bands at AL 26/41/56/70: foot 1-3, elite 3-7, boss 4-22 strikes', () => {
  const bad = []
  for (const al of ALS) {
    const E = P.expectedStrike(al)
    for (const [name, [hp]] of Object.entries(catalog.enemies)) {
      if (catalog.bosses[name]) continue
      const elite = ELITE.has(name)
      const s = P.foeHp(hp, elite ? 'elite' : 'foot', al) / E
      const [lo, hi] = elite ? [3, 7] : [1, 3]
      if (s < lo || s > hi) bad.push(`${name}@${al}=${s.toFixed(2)}`)
    }
    for (const [name, hp] of Object.entries(catalog.bosses)) {
      const s = P.foeHp(hp, 'boss', al) / E
      if (s < 4 || s > 22) bad.push(`${name}@${al}=${s.toFixed(2)}`)
    }
  }
  assert.deepEqual(bad, [])
})
check('courts term: 0 below AL10, 2 at AL10, 4 at AL15, 7 at AL20+', () => {
  assert.deepEqual([9, 10, 15, 20, 70].map((a) => P.courtsAt(a)), [0, 2, 4, 7, 7])
})
check('expected gear: 70 entries, non-decreasing, dmgInc(1) in [11,14], dmgInc(70) in [80,90]', () => {
  for (const arr of [P.EXPECTED_GEAR_DMG_INC, P.EXPECTED_GEAR_LIFE_INC]) {
    assert.equal(arr.length, 70)
    for (let i = 1; i < 70; i++) assert.ok(arr[i] >= arr[i - 1], `non-decreasing at ilvl ${i + 1}`)
  }
  assert.ok(P.EXPECTED_GEAR_DMG_INC[0] >= 11 && P.EXPECTED_GEAR_DMG_INC[0] <= 14)
  assert.ok(P.EXPECTED_GEAR_DMG_INC[69] >= 80 && P.EXPECTED_GEAR_DMG_INC[69] <= 90)
  assert.equal(P.EXPECTED_GEAR_LIFE_INC[0], 17.18)
})

// ---------- §11.3 affixes, stats, drops ----------
check('affix tier gates are strictly increasing and <= 73', () => {
  const gates = [...D.AFFIX_TIER_GATES, D.GREATER_TIER_GATE]
  for (let i = 1; i < gates.length; i++) assert.ok(gates[i] > gates[i - 1], `gate ${gates[i]}`)
  assert.ok(gates.every((g) => g <= P.ILVL_CAP))
})
check('Greater tier gate equals the Ancestral gate, both 60 (lead H2)', () => {
  assert.equal(D.GREATER_TIER_GATE, P.ANCESTRAL_MIN_ILVL); assert.equal(P.ANCESTRAL_MIN_ILVL, 60)
})
check('affix tier ranges: 7 tiers per kind, lo <= hi', () => {
  for (const [kind, rows] of Object.entries(D.AFFIX_TIER_RANGES)) {
    assert.equal(rows.length, 7, kind)
    for (const [lo, hi] of rows) assert.ok(lo <= hi, `${kind} ${lo}-${hi}`)
  }
})
check('STAT_KEYS: 45 keys (the 21 of 0.18, the 16 of the 0.19 Armory spec and the 8 of 0.24 itemization), each with a named consumer below', () => assert.equal(Object.keys(T.STAT_KEYS).length, 45))
// SPEC2 §4 consumer table: stat -> the function that must read it. Checked once T3 and T2 have landed.
const STAT_CONSUMERS = {
  dmgInc: ['combat.ts', 'action'], critChance: ['combat.ts', 'action'], critDamage: ['combat.ts', 'action'],
  attackSpeed: ['combat.ts', 'action'], parryWindow: ['combat.ts', 'damage'], riposteDmg: ['combat.ts', 'hit'],
  blockMit: ['combat.ts', 'damage'], dmgRed: ['combat.ts', 'damage'], lifeInc: ['journey.ts', 'maxHp'],
  spirit: ['journey.ts', 'maxSpirit'], stamina: ['journey.ts', 'maxStamina'], moveSpeed: ['simulation.ts', 'move'],
  staminaRegen: ['simulation.ts', 'move'], staminaCostRed: ['combat.ts', 'action'], spiritCostRed: ['combat.ts', 'action'],
  lifeOnHit: ['combat.ts', 'hit'], lifeRegen: ['combat.ts', 'update'], goldFind: ['combat.ts', 'hit'],
  magicFind: ['combat.ts', 'hit'], xpGain: ['journey.ts', 'xp'], stormGain: ['combat.ts', 'stormGain'],
  // 0.19 Armory. Attributes and armorInc are converted in stats.ts; offeringGain in procs.ts; the rest are read in combat.ts
  might: ['items/stats.ts', 'computeStats', 'ATTR_RULES'], grace: ['items/stats.ts', 'computeStats', 'ATTR_RULES'], lore: ['items/stats.ts', 'computeStats', 'ATTR_RULES'],
  resolve: ['items/stats.ts', 'computeStats', 'ATTR_RULES'], armor: ['combat.ts', 'damage'], armorInc: ['items/stats.ts', 'computeStats'],
  skillDmg: ['combat.ts', 'power'], poiseDmg: ['combat.ts', 'hit'], lifeOnKill: ['combat.ts', 'hit'], spiritOnKill: ['combat.ts', 'hit'],
  staminaOnKill: ['combat.ts', 'hit'], healInc: ['combat.ts', 'heal'], thorns: ['combat.ts', 'damage'], shieldDur: ['combat.ts', 'power'],
  offeringGain: ['items/procs.ts', 'fireEvent'], cooldownRed: ['combat.ts', 'power'],
  // 0.24 itemization (spec 2.2): the strike line reads the more layer; skillCrit and areaInc are skill sites; execute and riposteCrit sit in hit()
  dmgMore: ['combat.ts', 'action'], skillCrit: ['combat.ts', 'power'], areaInc: ['combat.ts', 'power'], dodgeWindow: ['simulation.ts', 'move'],
  life: ['journey.ts', 'maxHp'], spiritRegen: ['combat.ts', 'update'], execute: ['combat.ts', 'hit'], riposteCrit: ['combat.ts', 'hit'],
}
check('every STAT_KEYS entry has a §4 consumer entry, and no consumer names an unknown key', () => {
  assert.deepEqual(Object.keys(STAT_CONSUMERS).sort(), Object.keys(T.STAT_KEYS).sort())
})
// Body of `fn` in `src`: from its declaration to the closing brace at the same indent (empty if not found).
function bodyOf(src, fn) {
  const lines = src.split('\n')
  const decl = lines.findIndex((l) => new RegExp(`^\\s*(export\\s+|static\\s+|private\\s+|public\\s+|get\\s+)*(const\\s+|function\\s+)?${fn}\\s*(=|\\()`).test(l))
  if (decl < 0) return ''
  const indent = lines[decl].match(/^\s*/)[0].length
  let end = decl
  for (let i = decl + 1; i < lines.length; i++) {
    if (lines[i].match(/^\s*\}/) && lines[i].match(/^\s*/)[0].length === indent) { end = i; break }
  }
  return lines.slice(decl, end + 1).join('\n')
}
const CONSUMER_FILES = ['combat.ts', 'simulation.ts', 'journey.ts']
const consumersLanded = CONSUMER_FILES.every((f) => srcOf(`src/game/${f}`).includes('aggregateStats'))
checkWhenLanded('each stat is read inside its §4 consumer function', consumersLanded, 'T2 journey.ts and T3 combat/simulation aggregateStats wiring', () => {
  const bad = []
  for (const [key, [file, fn, table]] of Object.entries(STAT_CONSUMERS)) {
    const src = srcOf(`src/game/${file}`), body = bodyOf(src, fn)
    // an attribute is read by key through its rules table: the function must index the table, and the table must hold a rule for it
    const read = table
      ? body.includes(`${table}[`) && new RegExp(`^\\s*${key}: \\[\\{ stat: '`, 'm').test(src)
      : new RegExp(`\\.${key}\\b|['"]${key}['"]`).test(body)
    if (!read) bad.push(`${key} not read in ${file}:${fn}`)
  }
  assert.deepEqual(bad, [])
})
const freq = (kind, mf, ilvl) => {
  const w = P.rarityWeights(kind, mf, ilvl)
  const total = Object.values(w).reduce((s, x) => s + x, 0)
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / total]))
}
check('foot MF0 ilvl30 shares match tables.json rarityDrop.foot_mf0', () => {
  const f = freq('foot', 0, 30)
  near(f.normal, 0.68027, 6e-6); near(f.magic, 0.23129, 6e-6); near(f.rare, 0.07483, 6e-6); near(f.set, 0.00748, 6e-6); near(f.unique, 0.00612, 6e-6)
})
check('elite MF0 shares match tables.json rarityDrop.elite_mf0', () => {
  const f = freq('elite', 0, 30)
  near(f.normal, 0.41494, 6e-6); near(f.magic, 0.42324, 6e-6); near(f.rare, 0.13693, 6e-6); near(f.set, 0.01369, 6e-6); near(f.unique, 0.0112, 6e-6)
})
check('boss MF0 rare-or-better shares match tables.json rarityDrop.boss_mf0_rareplus', () => {
  const f = freq('boss', 0, 30)
  assert.equal(f.normal, 0); assert.equal(f.magic, 0)
  near(f.rare, 0.84615, 6e-6); near(f.set, 0.08462, 6e-6); near(f.unique, 0.06923, 6e-6)
})
check('drop shares sum to 1 (±1e-9) for foot, elite, boss at MF 0 and MF 100, ilvl 73', () => {
  for (const kind of ['foot', 'elite', 'boss']) for (const mf of [0, 100]) {
    const sum = Object.values(P.rarityWeights(kind, mf, 73)).reduce((s, x) => s + x, 0)
    const shares = freq(kind, mf, 73)
    near(Object.values(shares).reduce((s, x) => s + x, 0), 1, 1e-9); assert.ok(sum > 0)
  }
})
check('magic find is capped: MF 100 gives the same weights as MF 60', () => assert.deepEqual(P.rarityWeights('foot', 100, 73), P.rarityWeights('foot', 60, 73)))
// ---------- 0.24 drops: bands, drop chance, pity, currency (ITEMIZATION_SPEC 4) ----------
check('bandOf edges at 3/4, 8/9, 15/16, 21/22, 25/26, 40/41, 55/56', () => {
  assert.deepEqual([1, 3, 4, 8, 9, 15, 16, 21, 22, 25, 26, 40, 41, 55, 56, 70].map((a) => P.bandOf(a)), ['P', 'P', 'A1', 'A1', 'A2', 'A2', 'A3', 'A3', 'A4', 'A4', 'E1', 'E1', 'E2', 'E2', 'E3', 'E3'])
})
check('band edges match MISSION_TABLE (1-1 is AL 4, 1-9 AL 8, 2-9 AL 15, 3-8 AL 21, 4-6 AL 25) and TIDE_TIERS (26, 41, 56)', () => {
  const al = (id) => P.MISSION_TABLE.find((r) => r.id === id).al
  assert.deepEqual([al('1-1'), al('1-9'), al('2-9'), al('3-8'), al('4-6')], [4, 8, 15, 21, 25])
  assert.deepEqual(P.TIDE_TIERS.slice(1).map((t) => P.bandOf(t.base)), ['E1', 'E2', 'E3'])
})
check('BAND_MULT is the 4.2 table (normal 0 from E1, ancestral only in E3)', () => {
  const rows = { P: [1, 1, 1, 1, 1, 0], A1: [0.8, 1, 1.3, 1.2, 1.2, 0], A2: [0.6, 1, 1.6, 1.6, 1.5, 0], A3: [0.45, 0.8, 1.9, 2, 1.9, 0], A4: [0.35, 0.8, 2.2, 2.4, 2.2, 0],
    E1: [0, 0.8, 2.6, 1.8, 1.6, 0], E2: [0, 0.8, 3, 1.8, 1.4, 0], E3: [0, 0.8, 3.4, 1.8, 1.2, 1.5] }
  for (const [b, r] of Object.entries(rows)) assert.deepEqual(['normal', 'magic', 'rare', 'set', 'unique', 'ancestral'].map((k) => P.BAND_MULT[b][k]), r, b)
})
check('rarityWeights with a band: boss normal and magic are 0; a Mythic weighs 0 outside a boss kill in E3 at ilvl 60+', () => {
  for (const band of ['P', 'A1', 'A2', 'A3', 'A4', 'E1', 'E2', 'E3']) {
    const b = P.rarityWeights('boss', 0, 73, band)
    assert.equal(b.normal, 0, band); assert.equal(b.magic, 0, band)
    assert.equal(b.mythic, band === 'E3' ? P.MYTHIC_WEIGHT * P.TIER_MULT.boss : 0, band)
    for (const kind of ['foot', 'elite']) assert.equal(P.rarityWeights(kind, 0, 73, band).mythic, 0, kind + band)
  }
  assert.equal(P.rarityWeights('boss', 0, 59, 'E3').mythic, 0, 'no Mythic below ilvl 60')
  assert.equal(P.rarityWeights('foot', 0, 73, 'E1').normal, 0)
  assert.ok(P.rarityWeights('foot', 0, 40, 'A2').normal > 0)
})
check('drop chance: foot 0.24, elite 0.85, boss 1; foot 0.40 below level 5 and 0.10 from AL 26; legendary from ilvl 6', () => {
  assert.deepEqual({ ...P.DROP_CHANCE }, { foot: 0.24, elite: 0.85, boss: 1 })
  assert.equal(P.dropChance('foot', 10, 10), 0.24); assert.equal(P.dropChance('foot', 2, 4), 0.4); assert.equal(P.dropChance('foot', 2, 5), 0.24)
  assert.equal(P.dropChance('foot', 26, 30), 0.1); assert.equal(P.dropChance('foot', 25, 30), 0.24)
  for (const lvl of [1, 4, 30]) { assert.equal(P.dropChance('elite', 30, lvl), 0.85); assert.equal(P.dropChance('boss', 30, lvl), 1) }
  assert.equal(P.LEGENDARY_MIN_ILVL, 6); assert.deepEqual({ ...P.LEGENDARY_CHANCE }, { foot: 0.1, elite: 0.22, boss: 0.42 })
})
check('PITY thresholds are the 4.3 table; pathPointsTotal(60) is 59', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(P.PITY)), { legendary: [14, 20, 20], set: [90, 140, 140], unique: [110, 160, 220], ancestral: 10, mythic: 60 })
  assert.equal(P.pathPointsTotal(1), 0); assert.equal(P.pathPointsTotal(60), 59)
})
check('CURRENCY_WEIGHT is the 4.4 table and each gated currency has its area-level gate', () => {
  assert.deepEqual({ ...P.CURRENCY_WEIGHT }, { orb_transmute: 30, orb_augment: 24, orb_alchemy: 14, orb_regal: 8, orb_exalt: 5, orb_chaos: 4, orb_annul: 3, orb_scour: 3, orb_divine: 1.5, orb_ancestral: 0.5 })
  assert.deepEqual({ ...P.CURRENCY_MIN_AL }, { orb_exalt: 12, orb_annul: 12, orb_chaos: 16, orb_divine: 20 })
})
check('pityForce and recordDrop (craft.ts): each counter forces at its threshold per band group and resets on its target', () => {
  const craft = require(abs('src/game/items/craft.ts'))
  const rare = { rarity: 'rare', uid: 'a', baseId: 'w_macana', ilvl: 10, affixes: [] }
  const force = (pity, kind, band, ilvl) => craft.pityForce(pity, kind, band, ilvl)
  assert.equal(force({ elite: 109 }, 'elite', 'A1', 10), undefined); assert.equal(force({ elite: 110 }, 'elite', 'A1', 10), 'unique')
  assert.equal(force({ elite: 159 }, 'elite', 'E1', 30), undefined); assert.equal(force({ elite: 160 }, 'elite', 'E1', 30), 'unique')
  assert.equal(force({ elite: 219 }, 'boss', 'E2', 45), undefined); assert.equal(force({ elite: 220 }, 'boss', 'E2', 45), 'unique')
  assert.equal(force({ elite: 0, set: 89 }, 'elite', 'A2', 12), undefined); assert.equal(force({ elite: 0, set: 90 }, 'elite', 'A2', 12), 'set')
  assert.equal(force({ elite: 0, set: 139 }, 'elite', 'E2', 45), undefined); assert.equal(force({ elite: 0, set: 140 }, 'elite', 'E2', 45), 'set')
  assert.equal(force({ elite: 999, set: 999 }, 'foot', 'A1', 10), undefined, 'a foot kill is never forced')
  assert.equal(force({ elite: 0, ancestral: 10 }, 'boss', 'E3', 60), 'ancestral'); assert.equal(force({ elite: 0, ancestral: 9 }, 'boss', 'E3', 60), undefined)
  assert.equal(force({ elite: 0, ancestral: 10 }, 'boss', 'E3', 59), undefined, 'ancestral needs ilvl 60+')
  assert.equal(force({ elite: 0, ancestral: 10 }, 'elite', 'E3', 70), undefined, 'ancestral pity counts boss kills only')
  // a Mythic is forced only once a Mythic def exists (wave 3 ships them); until then the counter must not force plain uniques forever
  const hasMythic = require(abs('src/game/items/data.ts')).UNIQUES.some((u) => u.mythic)
  assert.equal(force({ elite: 0, mythic: 60, ancestral: 10 }, 'boss', 'E3', 70), hasMythic ? 'mythic' : 'ancestral', 'a Mythic outranks an ancestral')
  assert.equal(force({ elite: 0, mythic: 60 }, 'boss', 'E2', 70), undefined, 'a Mythic comes from E3 only')
  if (!hasMythic) assert.equal(force({ elite: 0, mythic: 999 }, 'boss', 'E3', 70), undefined, 'no Mythic def: nothing to force')
  // counters: legendary counts every rare-or-better drop; set and unique count elite and boss kills and reset on a hit
  const j = { pity: { elite: 5 }, foundUniques: [] }
  craft.recordDrop(j, 'foot', rare, 'A1', 10); assert.equal(j.pity.legendary, 1); assert.equal(j.pity.elite, 5, 'a foot kill moves no elite counter')
  craft.recordDrop(j, 'elite', { ...rare, rarity: 'legendary' }, 'A1', 12); assert.equal(j.pity.legendary, 0); assert.equal(j.pity.elite, 6); assert.equal(j.pity.set, 1)
  craft.recordDrop(j, 'elite', { ...rare, rarity: 'unique', uniqueId: 'tidewarden_gauntlets' }, 'A1', 12)
  assert.equal(j.pity.elite, 0); assert.equal(j.pity.set, 2); assert.deepEqual(j.foundUniques, ['tidewarden_gauntlets'])
  craft.recordDrop(j, 'boss', { ...rare, rarity: 'set', setId: 'sunline' }, 'A1', 12); assert.equal(j.pity.set, 0); assert.equal(j.pity.elite, 1)
  craft.recordDrop(j, 'boss', null, 'E3', 65); assert.equal(j.pity.ancestral, 1); assert.equal(j.pity.mythic, 1)
  craft.recordDrop(j, 'boss', { ...rare, rarity: 'ancestral' }, 'E3', 65); assert.equal(j.pity.ancestral, 0); assert.equal(j.pity.mythic, 2)
})
checkWhenLanded('validateItem rejects a unique on the wrong base, a set on a non-set base, and a normal with affixes', exists('src/game/items/index.ts') && srcOf('src/game/items/index.ts').includes('validateItem'), 'T1 items/index.ts', () => {
  const idx = require(abs('src/game/items/index.ts'))
  const base = (baseId) => ({ uid: 'x', baseId, ilvl: 10, rarity: 'normal', affixes: [] })
  assert.equal(idx.validateItem({ ...base('w_macana'), rarity: 'unique', uniqueId: 'undertow_blade' }).ok, true)
  assert.equal(idx.validateItem({ ...base('w_azagaya'), rarity: 'unique', uniqueId: 'undertow_blade' }).ok, false)
  assert.equal(idx.validateItem({ ...base('w_macana'), rarity: 'set', setId: 'sunline' }).ok, false)
  assert.equal(idx.validateItem({ ...base('c_mail'), affixes: [{ family: 'spirit', side: 'suffix', tier: 1, value: 2 }] }).ok, false)
})
checkWhenLanded('rollItem clamps ilvl to 73 (generate.ts)', srcOf('src/game/items/generate.ts').includes('rollItem'), 'T1 items/generate.ts', () => {
  const gen = require(abs('src/game/items/generate.ts'))
  const item = gen.rollItem({ ilvl: 200, slot: 'chest', kind: 'boss', magicFind: 0, rng: () => 0.5 })
  if (item) assert.ok(item.ilvl <= 73)
})

// ---------- data integrity (T0 owns data.ts) ----------
check('BASES: 147 entries (the 34 of 0.18 first, unchanged); its 7 weapons in catalog order with catalog names; 5 tiers of each school', () => {
  assert.equal(D.BASES.length, 147)
  const old = D.BASES.slice(0, 34)
  const weapons = old.filter((b) => b.slot === 'weapon')
  assert.equal(weapons.length, 7)
  weapons.forEach((b, i) => { assert.equal(b.weaponSchool, i); assert.equal(b.name, catalog.weapons[i].name) })
  assert.equal(new Set(D.BASES.map((b) => b.id)).size, 147)
  assert.equal(D.BASES.filter((b) => b.slot === 'weapon').length, 35)
})
check('base implicit stats are STAT_KEYS keys and slots are valid', () => {
  for (const b of D.BASES) {
    assert.ok(T.SLOTS.includes(b.slot), b.id)
    if (b.implicit && b.implicit.kind === 'stat') assert.ok(Object.hasOwn(T.STAT_KEYS, b.implicit.stat), b.id)
  }
})
check('ring bases fit ring1 and ring2 through baseFitsSlot; amulets fit only amulet', () => {
  const rings = D.BASES.filter((b) => b.id.startsWith('r_'))
  assert.equal(rings.length, 12)
  for (const r of rings) { assert.ok(D.baseFitsSlot(r, 'ring1')); assert.ok(D.baseFitsSlot(r, 'ring2')); assert.ok(!D.baseFitsSlot(r, 'helm')) }
  assert.ok(!D.baseFitsSlot(D.BASE_BY_ID.a_shell, 'ring2'))
})
check('AFFIX_FAMILIES: the 20 of 0.18 first and unchanged, at least 60 in all, slots and stats valid, every family has a tier kind', () => {
  assert.ok(D.AFFIX_FAMILIES.length >= 60, `${D.AFFIX_FAMILIES.length} families`)
  assert.deepEqual(D.AFFIX_FAMILIES.slice(0, 20).map((f) => f.id), ['dmgInc', 'lifeInc', 'critChance', 'critDamage', 'attackSpeed', 'blockMit', 'parryWindow', 'riposteDmg', 'spirit', 'stamina', 'moveSpeed', 'dmgRed', 'lifeOnHit', 'goldFind', 'magicFind', 'xpGain', 'spiritCostRed', 'staminaCostRed', 'staminaRegen', 'stormGain'])
  for (const f of D.AFFIX_FAMILIES) {
    assert.ok(f.group === 'tenet' ? (!f.stat || Object.hasOwn(T.STAT_KEYS, f.stat)) : Object.hasOwn(T.STAT_KEYS, f.stat), f.id)
    assert.ok(f.slots.every((s) => T.SLOTS.includes(s)), f.id)
    assert.ok(Object.hasOwn(D.AFFIX_TIER_RANGES, f.kind), f.id)
  }
})
check('UNIQUES: the 14 hooked uniques of 0.18 (each hook used once) plus at least 36 more, bases exist, mods use STAT_KEYS', () => {
  assert.ok(D.UNIQUES.length >= 50, `${D.UNIQUES.length} uniques`)
  const hooked = D.UNIQUES.filter((u) => u.hook)
  assert.equal(hooked.length, 14)
  assert.equal(new Set(hooked.map((u) => u.hook)).size, 14)
  assert.equal(new Set(T.HOOK_IDS).size, 14)
  for (const u of D.UNIQUES) {
    assert.ok(Object.hasOwn(D.BASE_BY_ID, u.baseId), `${u.id} base ${u.baseId}`)
    if (u.hook) assert.ok(T.HOOK_IDS.includes(u.hook), u.id)
    for (const m of u.mods) assert.ok(Object.hasOwn(T.STAT_KEYS, m.stat), `${u.id} ${m.stat}`)
  }
  assert.deepEqual(D.UNIQUE_BY_ID.undertow_blade.mods, [{ stat: 'dmgInc', value: 10 }]) // H12: no fixed riposte +80
})
check('SETS: 11 sets (the 4 of 0.18 with 3 allowed bases, 6 with 5, the 4-piece cowrie uniques), all bases exist, no base in two sets, stats valid', () => {
  assert.equal(D.SETS.length, 11)
  const seen = new Set()
  for (const [i, s] of D.SETS.entries()) {
    assert.equal(s.allowedBases.length, i < 4 ? 3 : s.uniquesOnly ? 4 : 5, s.id)
    for (const b of s.allowedBases) { assert.ok(Object.hasOwn(D.BASE_BY_ID, b), `${s.id} ${b}`); assert.ok(!seen.has(b), b); seen.add(b) }
    for (const m of [...s.twoPiece, ...s.threePiece]) assert.ok(Object.hasOwn(T.STAT_KEYS, m.stat), `${s.id} ${m.stat}`)
  }
})
check('MATERIALS: 19 unique ids (12 of 0.18, 6 Armory materials and the Divine orb); ORBS: 10, all orb_* materials', () => {
  assert.equal(D.MATERIALS.length, 19)
  assert.equal(new Set(D.MATERIALS.map((m) => m.id)).size, 19)
  assert.equal(D.ORBS.length, 10)
  for (const o of D.ORBS) assert.ok(D.MATERIALS.some((m) => m.id === o.id), o.id)
})
// ---------- 0.24 itemization wave 2 (spec 12: items 5 and 7) ----------
const S24 = require(abs('src/game/items/stats.ts'))
check('attrPointsTotal is 0, 20, 30, 71 at levels 1, 18, 26, 60 and never decreases; pathPointsTotal(60) is 59', () => {
  assert.deepEqual([1, 18, 26, 60].map(S24.attrPointsTotal), [0, 20, 30, 71])
  let last = -1
  for (let l = 0; l <= 80; l++) { const t = S24.attrPointsTotal(l); assert.ok(t >= last, `level ${l}`); last = t }
  assert.equal(P.pathPointsTotal(60), 59)
})
check('more layer: no affix family has stat dmgMore, every authored entry is inside its class cap, the product stops at 3.0 and the best authored strike stays at or under 2.0', () => {
  assert.equal(D.AFFIX_FAMILIES.some((f) => f.stat === 'dmgMore'), false)
  const authored = [] // [class, value]: Ember lines are weapon (a weapon) or gear (any other slot); an Awakening is attr; sets and uniques use their own more flags
  for (const l of D.EMBER_LINES) for (const m of l.mods) if (m.more) authored.push(['weapon', m.value], ['gear', m.value])
  for (const k of Object.keys(S24.AWAKENINGS)) for (const a of S24.AWAKENINGS[k]) for (const m of a.mods) if (m.more) authored.push(['attr', m.value])
  // a unique's or an aspect's class is its slot's: weapon, else gear
  for (const u of D.UNIQUES) for (const m of u.mods) if (m.more) authored.push([D.BASE_BY_ID[u.baseId].slot === 'weapon' ? 'weapon' : 'gear', m.hi ?? m.value])
  for (const a of D.ASPECTS) for (const m of a.mods ?? []) if (m.more) for (const slot of D.aspectSlots(a)) authored.push([slot === 'weapon' ? 'weapon' : 'gear', m.hi])
  for (const n of require(abs('src/game/skills.ts')).BOARD) if (n.skill?.mod.dmgMore > 0) authored.push(['board', n.skill.mod.dmgMore, n.skill.skill])
  authored.push(['skill', require(abs('src/game/skills.ts')).supportMod('gem_guanin_5', 'storm').dmgMore, 'storm'])
  for (const s of D.SETS) for (const m of [...s.twoPiece, ...s.threePiece, ...(s.fivePiece ?? [])]) if (m.more) authored.push(['set', m.value])
  assert.ok(authored.length >= 4, 'Ember lines and Awakenings author more entries')
  for (const [cls, v] of authored) assert.ok(v <= S24.MORE_CLASS_CAP[cls], `${cls} ${v}`)
  const all = Object.entries(S24.MORE_CLASS_CAP).map(([cls, value]) => ({ cls, source: 'x', value }))
  assert.ok(S24.moreMult(all, new Set()) <= S24.MORE_CAP + 1e-9 && S24.moreMult(all, new Set()) > 2.9, 'every class at its cap meets the 3.0 ceiling')
  // only the highest entry of a class counts; a negative entry always does
  const two = [{ cls: 'gear', source: 'a', value: 10 }, { cls: 'gear', source: 'b', value: 20 }]
  assert.ok(Math.abs(S24.moreMult(two, new Set()) - 1.2) < 1e-9)
  assert.ok(Math.abs(S24.moreMult([...two, { cls: 'gear', source: 'c', value: -20 }], new Set()) - 0.96) < 1e-9)
  const best = {}
  for (const [cls, v, skill] of authored) if (!skill) best[cls] = Math.max(best[cls] ?? 0, v) // a plain strike: skill-bound entries do not count
  const prod = Object.values(best).reduce((p, v) => p * (1 + v / 100), 1)
  assert.ok(prod <= 2.0, `best authored strike product ${prod.toFixed(3)}`)
})
check('RARITY_COLORS covers every rarity; SALVAGE_TIDESTONES normal/magic/rare/legendary/unique/set/ancestral = 1/2/5/9/14/12/30', () => {
  for (const r of T.RARITIES_ORDER) assert.ok(D.RARITY_COLORS[r], r)
  assert.deepEqual(T.RARITIES_ORDER.map((r) => D.SALVAGE_TIDESTONES[r]), [1, 2, 5, 9, 14, 12, 30])
})
const MATERIAL_IDS = D.MATERIALS.map((m) => m.id)
const materialsInCatalog = MATERIAL_IDS.every((id) => Object.hasOwn(catalog.items, id))
checkWhenLanded('every crafting material id exists in catalog items (lead H1)', materialsInCatalog, 'T2 catalog.ts material ids', () => {
  assert.deepEqual(MATERIAL_IDS.filter((id) => !Object.hasOwn(catalog.items, id)), [])
})

// ---------- 0.24 spec 12.6: the Currents board is one consistent graph ----------
check('board: 64 nodes with ids 0-63, 0-16 mirror catalog.tidePath, new costs sum to 85, each Current 16, requirements exist without a cycle, excl is symmetric', () => {
  const { BOARD, CURRENTS } = require(abs('src/game/skills.ts'))
  assert.deepEqual(BOARD.map((n) => n.id), [...Array(64).keys()])
  catalog.tidePath.forEach(([name, , cost], i) => assert.deepEqual([BOARD[i].name, BOARD[i].cost, BOARD[i].pool], [name, cost, 'stones']))
  assert.equal(BOARD.filter((n) => n.pool === 'path').reduce((s, n) => s + n.cost, 0), 85)
  for (const c of CURRENTS) assert.equal(BOARD.filter((n) => n.current === c).length, 16, c)
  const done = new Set()
  const walk = (id, seen) => { assert.ok(BOARD[id], `missing node ${id}`); assert.ok(!seen.has(id), `cycle through ${id}`); if (done.has(id)) return; BOARD[id].req.forEach((r) => walk(r, new Set([...seen, id]))); done.add(id) }
  for (const n of BOARD) {
    walk(n.id, new Set())
    if (n.excl !== undefined) assert.equal(BOARD[n.excl].excl, n.id, `${n.name} excl`)
    for (const m of n.mods ?? []) assert.ok(Object.hasOwn(T.STAT_KEYS, m.stat) && (m.when === undefined || T.COND_IDS.includes(m.when)), `${n.name} ${m.stat}`)
    if (n.proc) assert.ok(T.EVENT_IDS.includes(n.proc.on) && T.EFFECT_IDS.includes(n.proc.effect), `${n.name} proc`)
  }
  for (const id of [17, 18, 25, 28, 29, 39, 51, 52]) assert.deepEqual(BOARD[id].req, [], `first-tier node ${id} needs a sunstone node`)
})

// ---------- §11.5 layering grep ----------
const FORBIDDEN = (spec) => /(^|\/)(combat|simulation|journey|actors)$/.test(spec) || /(^|\/)ui(\/|$)/.test(spec) || spec === 'three' || spec.startsWith('three/')
const layeredFiles = [...fs.readdirSync(abs('src/game/items')).filter((f) => f.endsWith('.ts')).map((f) => `src/game/items/${f}`), 'src/game/progression.ts']
check('items/*.ts and progression.ts import nothing from combat, simulation, journey, actors, ui or three', () => {
  const bad = []
  for (const rel of layeredFiles) {
    for (const m of read(rel).matchAll(/(?:from|require\()\s*['"]([^'"]+)['"]/g)) if (FORBIDDEN(m[1])) bad.push(`${rel} -> ${m[1]}`)
  }
  assert.deepEqual(bad, [])
})
check('combat.ts and simulation.ts never read .affixes or .uniqueId', () => {
  const bad = []
  for (const f of ['combat.ts', 'simulation.ts']) if (/\.affixes\b|\.uniqueId\b/.test(read(`src/game/${f}`))) bad.push(f)
  assert.deepEqual(bad, [])
})

// ---------- §5.2 hits-to-die bands (gated): M(AL) / foePower(base, AL, kind), boss power 19 ----------
check('hits-to-die at AL 26/41/56/70: foot 15-30, elite 12-20, boss 10-16', () => {
  const HTD_BANDS = { foot: [15, 30], elite: [12, 20], boss: [10, 16] }
  const bad = []
  const foes = [...Object.entries(catalog.enemies).filter(([n]) => !catalog.bosses[n]).map(([n, [, pw]]) => [n, pw, ELITE.has(n) ? 'elite' : 'foot']), ...Object.keys(catalog.bosses).map((n) => [n, catalog.enemies[n]?.[1] ?? 19, 'boss'])]
  for (const al of ALS) for (const [name, power, kind] of foes) {
    const v = P.expectedMaxHp(al) / P.foePower(power, al, kind), [lo, hi] = HTD_BANDS[kind]
    if (v < lo || v > hi) bad.push(`${name}@${al}=${v.toFixed(2)}`)
  }
  assert.deepEqual(bad, [])
})

// ---------- story balance vs 0.16 (review fix): per mission, naked player at the mission's start, ±25% ----------
{
  const { campaign } = require(abs('src/game/missions.ts'))
  const lvl016 = (x) => { let l = 1, c = 0; while (l < 30 && x >= c + 120 + (l - 1) * 95) { c += 120 + (l - 1) * 95; l++ } return l }
  const rows = []
  let x016 = 0, x017 = 0
  for (const m of campaign) {
    const row = P.MISSION_TABLE.find((r) => r.id === m.id)
    let k016 = 0, k017 = 0
    for (const b of m.steps) if (b.kind === 'fight' || b.kind === 'fleet') {
      const kind = b.kind === 'fleet' ? 'boat' : catalog.bosses[b.enemy] ? 'boss' : 'foot'
      k016 += (b.count || 1) * { foot: 30, boat: 55, boss: 70 }[kind]
      k017 += (b.count || 1) * P.killXp(row.al, kind)
    }
    rows.push({ row, lv0: lvl016(x016), lv: P.levelForXp(x017) })
    x016 += m.xp + k016
    x017 += row.budgetXp + k017
  }
  check('MISSION_TABLE lv0/lv match the 0.16 and 0.17 level at each mission start (missions + kill XP)', () => {
    assert.deepEqual(rows.filter((r) => r.row.lv0 !== r.lv0 || r.row.lv !== r.lv).map((r) => `${r.row.id} ${r.row.lv0}/${r.row.lv} vs ${r.lv0}/${r.lv}`), [])
  })
  check('story strikes-to-kill and hits-to-die (Raider, a 990 boss) stay within ±25% of 0.16 at every mission', () => {
    const bad = []
    for (const { row, lv0, lv } of rows) {
      const sc = P.storyFoeScale(row.al), act = P.storyMult(row.act), courts = P.courtsAt(row.al)
      const life = (L) => 120 + (L - 1) * 18 + courts * 20, strike = (L) => 42 * (1 + 0.075 * (L - 1))
      const pairs = {
        raiderTtk: [Math.round(70 * act) / strike(lv0), Math.round(70 * sc.hp) / strike(lv)],
        raiderHtd: [life(lv0) / Math.round(11 * act), life(lv) / Math.round(11 * sc.power)],
        bossTtk: [990 / strike(lv0), Math.round(990 * sc.bossHp) / strike(lv)],
        bossHtd: [life(lv0) / Math.round(19 * act), life(lv) / Math.round(19 * sc.power)],
      }
      for (const [k, [old, now]] of Object.entries(pairs)) if (Math.abs(now / old - 1) > 0.25) bad.push(`${row.id} ${k} 0.16 ${old.toFixed(2)} 0.17 ${now.toFixed(2)}`)
    }
    assert.deepEqual(bad, [])
  })
}

// ---------- output ----------
if (mutateArg) {
  const killedBy = MUTANTS[mutateArg].killedBy
  if (failed.length === 0) { console.log(`MUTANT ${mutateArg} SURVIVED: no assertion failed`); process.exit(2) }
  const hit = failed.some((f) => f.startsWith(killedBy))
  console.log(`MUTANT ${mutateArg} KILLED by ${hit ? 'the intended assertion' : 'OTHER assertions (intended was: ' + killedBy + ')'}:`)
  for (const f of failed) console.log('  FAIL ' + f)
  process.exit(1)
}
for (const line of report) console.log('REPORT ' + line)
for (const line of pending) console.log('PENDING ' + line)
for (const f of failed) console.log('FAIL ' + f)
console.log(`progression-check: ${passed.length} passed, ${failed.length} failed, ${pending.length} pending`)
process.exit(failed.length ? 1 : 0)
