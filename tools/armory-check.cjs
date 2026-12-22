// 0.19 Armory: item data, stat engine and proc engine invariants. Usage: node tools/armory-check.cjs [--strict]
// A section whose content has not landed yet prints PENDING and does not fail, unless --strict (the release gate) is given.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const ts = require('typescript')
const ROOT = path.join(__dirname, '..')
const TS_OPTS = { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), TS_OPTS).outputText, file)
const req = (rel) => require(path.join(ROOT, rel))
const STRICT = process.argv.includes('--strict')
const T = req('src/game/items/types.ts'), D = req('src/game/items/data.ts'), S = req('src/game/items/stats.ts')
const PR = req('src/game/items/procs.ts'), L = req('src/game/items/labels.ts'), B = req('src/game/items/data/bases.ts')
const G = req('src/game/items/generate.ts')

let pass = 0, fail = 0, pending = 0
function check(name, fn, landed = true) {
  if (!landed && !STRICT) { pending++; console.log(`PENDING ${name}`); return }
  try { fn(); pass++ } catch (e) { fail++; console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 3).join(' | ')}`) }
}
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.011, `${what ?? ''} ${a} != ${b}`)
const uniq = (rows, what) => { const ids = rows.map((r) => r.id); assert.equal(new Set(ids).size, ids.length, `${what} ids repeat: ${ids.filter((x, i) => ids.indexOf(x) !== i)}`) }
const statOk = (s) => s in T.STAT_KEYS
// Stats that describe the player alone: a condition about the target makes no sense on them (SPEC "Numbers already fixed").
const TARGET_OK = new Set(['dmgInc', 'dmgMore', 'critChance', 'critDamage', 'poiseDmg', 'skillDmg']) // combat.ts hit() reads these again per target
function modOk(m, where) {
  assert.ok(statOk(m.stat), `${where}: unknown stat ${m.stat}`)
  if (m.when !== undefined) {
    assert.ok(T.COND_IDS.includes(m.when), `${where}: unknown condition ${m.when}`)
    assert.ok(!T.ATTR_KEYS.includes(m.stat), `${where}: attribute ${m.stat} must not be conditional`)
    if (T.TARGET_CONDS.includes(m.when)) assert.ok(TARGET_OK.has(m.stat), `${where}: ${m.stat} cannot use target condition ${m.when}`)
  }
}
function procOk(p, where) {
  assert.ok(T.EVENT_IDS.includes(p.on), `${where}: unknown event ${p.on}`)
  assert.ok(T.EFFECT_IDS.includes(p.effect), `${where}: unknown effect ${p.effect}`)
  if (p.chance !== undefined) assert.ok(p.chance > 0 && p.chance <= 1, `${where}: chance ${p.chance}`)
  if (p.cooldown !== undefined) assert.ok(p.cooldown > 0, `${where}: cooldown ${p.cooldown}`)
  if (p.on === 'tick' || p.on === 'hit') assert.ok(p.chance !== undefined || p.cooldown !== undefined || p.effect === 'offering', `${where}: a ${p.on} proc needs a chance or a cooldown`)
}

// ---------- 0.18 ids survive ----------
const OLD_BASES = ['w_tidecall', 'w_macana', 'w_azagaya', 'w_guayacan', 'w_pedernal', 'w_atlatl', 'w_toledo', 'o_targe', 'o_buckler', 'o_tideshield', 'o_coralguard',
  'h_cap', 'h_hood', 'h_helm', 'h_crown', 'c_jerkin', 'c_mail', 'c_coat', 'c_breaker', 'g_hand_wrap', 'g_grip', 'g_gauntlet', 'g_lodestone', 'b_sandal', 'b_hide',
  'b_sea_leather', 'b_surf', 'a_shell', 'a_tooth', 'a_pearl', 'r_brass', 'r_coral', 'r_jade', 'r_ember']
const OLD_FAMILIES = ['dmgInc', 'lifeInc', 'critChance', 'critDamage', 'attackSpeed', 'blockMit', 'parryWindow', 'riposteDmg', 'spirit', 'stamina', 'moveSpeed', 'dmgRed',
  'lifeOnHit', 'goldFind', 'magicFind', 'xpGain', 'spiritCostRed', 'staminaCostRed', 'staminaRegen', 'stormGain']
const OLD_SETS = ['sovereign_tide', 'sunline', 'reef_runner', 'drowned_rite']
check('the 34 bases, 20 affix families, 14 hook uniques and 4 sets of 0.18 keep their ids', () => {
  for (const id of OLD_BASES) assert.ok(D.BASE_BY_ID[id], `base ${id}`)
  for (const id of OLD_FAMILIES) { assert.ok(D.AFFIX_FAMILY_BY_ID[id], `family ${id}`); assert.equal(D.AFFIX_FAMILY_BY_ID[id].stat, id); assert.equal(D.AFFIX_FAMILY_BY_ID[id].when, undefined) }
  assert.deepEqual(D.UNIQUES.filter((u) => u.hook).map((u) => u.hook).sort(), [...T.HOOK_IDS].sort())
  for (const id of OLD_SETS) { assert.ok(D.SET_BY_ID[id], `set ${id}`); assert.equal(D.SET_BY_ID[id].allowedBases.length, 3) }
})

// ---------- bases ----------
const ICONS = ['CircleDot', 'Columns2', 'Crosshair', 'Crown', 'Feather', 'Footprints', 'Gem', 'Hammer', 'Hand', 'HardHat', 'Shell', 'Shield', 'ShieldHalf', 'Shirt', 'Slash', 'Sun', 'Sword', 'WandSparkles']
const NEW_AMULETS = ['a_feather', 'a_guanin_disc', 'a_jaguar_fang', 'a_cemi', 'a_sunstone', 'a_storm_eye', 'a_ancestor']
const NEW_RINGS = ['r_shell', 'r_bone', 'r_obsidian', 'r_pearl', 'r_guanin', 'r_serpent', 'r_sun', 'r_ancestor']
const grid = D.BASE_FAMILIES.filter((f) => f.id !== 'amulet' && f.id !== 'ring')
function cellId(fam, tier) {
  const held = Object.entries(B.BASE_PATCH).find(([, p]) => p.family === fam.id && p.tier === tier)
  return held ? held[0] : `${fam.id}_${tier}`
}
check('27 families; every base is unique, known to its family and uses an allowed icon', () => {
  assert.equal(D.BASE_FAMILIES.length, 27); uniq(D.BASES, 'base')
  for (const b of D.BASES) {
    assert.ok(D.FAMILY_BY_ID[b.family], `${b.id}: family ${b.family}`)
    assert.equal(D.FAMILY_BY_ID[b.family].slot, b.slot, `${b.id}: slot`)
    assert.ok(b.tier >= 1 && b.tier <= 5, `${b.id}: tier`)
    assert.ok(ICONS.includes(b.icon), `${b.id}: icon ${b.icon}`)
    assert.ok(b.reqLevel >= 1 && b.reqLevel <= 56, `${b.id}: reqLevel ${b.reqLevel}`)
    for (const m of b.extra ?? []) modOk(m, b.id)
    if (b.implicit?.kind === 'stat') modOk(b.implicit, b.id)
  }
})
check('147 bases: every grid cell exists with the pinned id, the armour of its weight, and reqLevel rising with tier', () => {
  for (const fam of grid) {
    let last = 0
    for (let tier = 1; tier <= 5; tier++) {
      const id = cellId(fam, tier), b = D.BASE_BY_ID[id]
      assert.ok(b, `missing ${id}`)
      assert.equal(b.family, fam.id, `${id}: family`); assert.equal(b.tier, tier, `${id}: tier`)
      assert.ok(b.reqLevel >= last, `${id}: reqLevel ${b.reqLevel} below tier ${tier - 1}`); last = b.reqLevel
      if (fam.weight) { assert.equal(b.weight, fam.weight, `${id}: weight`); assert.equal(b.armor, B.tierArmor(fam.slot, fam.weight, tier), `${id}: armor`) }
      if (fam.slot === 'weapon') assert.equal(typeof b.weaponSchool, 'number', `${id}: weaponSchool`)
    }
  }
  for (const id of [...NEW_AMULETS, ...NEW_RINGS]) assert.ok(D.BASE_BY_ID[id], `missing ${id}`)
  assert.equal(D.BASES.filter((b) => b.slot === 'amulet').length, 10); assert.equal(D.BASES.filter((b) => b.slot === 'ring1').length, 12)
  assert.equal(D.BASES.length, 147)
}, B.NEW_BASES.length > 0)

// ---------- affixes ----------
check('affix families: unique, valid stat and condition, a conditional id differs from its stat', () => {
  uniq(D.AFFIX_FAMILIES, 'affix family')
  for (const f of D.AFFIX_FAMILIES) {
    // 0.24 tenets (group 'tenet') are behaviours: most carry a proc or a bridge and no stat; the stat ones are checked in loot-check
    if (f.stat || f.group !== 'tenet') modOk({ stat: f.stat, when: f.when }, f.id)
    assert.ok(f.scale > 0, `${f.id}: scale`); assert.ok(f.slots.length > 0 && f.slots.every((s) => T.SLOTS.includes(s)), `${f.id}: slots`)
    assert.ok(D.AFFIX_TIER_RANGES[f.kind], `${f.id}: kind ${f.kind}`)
    if (f.when) assert.notEqual(f.id, f.stat, `${f.id}: conditional family needs its own id`)
    assert.equal(f.kind === 'flatAttr', T.ATTR_KEYS.includes(f.stat), `${f.id}: flatAttr is for attributes only`)
    assert.equal(f.kind === 'flatArmor', f.stat === 'armor', `${f.id}: flatArmor is for armor only`)
  }
})
check('at least 60 affix families; every stat has an unconditional family; 4 or more a side on every slot', () => {
  assert.ok(D.AFFIX_FAMILIES.length >= 60, `${D.AFFIX_FAMILIES.length} families`)
  for (const slot of T.SLOTS) for (const side of ['prefix', 'suffix'])
    assert.ok(D.AFFIX_FAMILIES.filter((f) => f.side === side && f.slots.includes(slot)).length >= 4, `${slot} has fewer than 4 ${side} families`)
  // dmgMore is the 0.24 'more' layer: it comes only from weapons, sets, awakenings and the board, never from an affix family
  for (const k of Object.keys(T.STAT_KEYS)) if (k !== 'dmgMore') assert.ok(D.AFFIX_FAMILIES.some((f) => f.stat === k && !f.when), `no unconditional family for ${k}`)
}, D.AFFIX_FAMILIES.length > 20)

// ---------- uniques, sets, aspects ----------
const basesLanded = B.NEW_BASES.length > 0
check('uniques: unique ids, known base, non-zero modifiers, a hook or procs or a conditional modifier', () => {
  uniq(D.UNIQUES, 'unique')
  for (const u of D.UNIQUES) {
    assert.ok(D.BASE_BY_ID[u.baseId] || !basesLanded, `${u.id}: base ${u.baseId}`)
    for (const m of u.mods) { modOk(m, u.id); assert.ok(m.value !== 0, `${u.id}: zero modifier`) }
    for (const p of u.procs ?? []) { procOk(p, u.id); assert.ok(p.value > 0, `${u.id}: proc value`) }
    assert.ok(u.hook || (u.procs ?? []).length || u.mods.some((m) => m.when) || u.signature, `${u.id}: no power`)
  }
  const perBase = {}
  for (const u of D.UNIQUES) perBase[u.baseId] = (perBase[u.baseId] ?? 0) + 1
  assert.ok(Math.max(...Object.values(perBase)) <= 2, 'more than 2 uniques on one base')
})
check('at least 50 uniques: at least 3 for every slot and 2 for every weapon school', () => {
  assert.ok(D.UNIQUES.length >= 50, `${D.UNIQUES.length} uniques`)
  const slotOf = (u) => D.BASE_BY_ID[u.baseId].slot
  for (const slot of T.SLOTS.filter((s) => s !== 'ring2')) assert.ok(D.UNIQUES.filter((u) => slotOf(u) === slot).length >= 3, `fewer than 3 uniques for ${slot}`)
  for (let i = 0; i < 7; i++) assert.ok(D.UNIQUES.filter((u) => D.BASE_BY_ID[u.baseId].weaponSchool === i).length >= 2, `fewer than 2 uniques for school ${i}`)
}, D.UNIQUES.length > 14 && basesLanded)
check('sets: no base in two sets; a 5-piece set has fivePiece and a capstone', () => {
  uniq(D.SETS, 'set')
  const seen = new Set()
  for (const s of D.SETS) {
    for (const id of s.allowedBases) { assert.ok(!seen.has(id), `${s.id}: base ${id} is in two sets`); seen.add(id); assert.ok(D.BASE_BY_ID[id] || !basesLanded, `${s.id}: base ${id}`) }
    for (const m of [...s.twoPiece, ...s.threePiece, ...(s.fivePiece ?? [])]) modOk(m, s.id)
    for (const p of s.capstone ?? []) procOk(p, s.id)
    assert.ok((s.uniquesOnly ? [4] : [3, 5]).includes(s.allowedBases.length), `${s.id}: ${s.allowedBases.length} pieces`)
    if (s.allowedBases.length === 5) assert.ok(s.fivePiece?.length && s.capstone?.length, `${s.id}: needs fivePiece and capstone`)
  }
})
check('11 sets; each 5-piece set sits on 5 different slots', () => {
  assert.equal(D.SETS.length, 11)
  for (const s of D.SETS.filter((x) => x.uniquesOnly)) assert.deepEqual(D.UNIQUES.filter((u) => u.set === s.id).map((u) => u.baseId).sort(), [...s.allowedBases].sort(), `${s.id}: a unique for every piece`)
  for (const s of D.SETS.filter((x) => x.allowedBases.length === 5))
    assert.equal(new Set(s.allowedBases.map((id) => D.BASE_BY_ID[id].slot)).size, 5, `${s.id}: slots repeat`)
}, D.SETS.length > 4 && basesLanded)
check('aspects: at least 40, at least 8 per category, lo <= hi, mods or a proc', () => {
  uniq(D.ASPECTS, 'aspect'); assert.ok(D.ASPECTS.length >= 40, `${D.ASPECTS.length} aspects`)
  for (const c of T.ASPECT_CATEGORIES) assert.ok(D.ASPECTS.filter((a) => a.category === c).length >= 8, `fewer than 8 ${c} aspects`)
  for (const a of D.ASPECTS) {
    assert.ok((a.mods ?? []).length || a.proc, `${a.id}: empty`)
    for (const m of a.mods ?? []) { modOk(m, a.id); assert.ok(m.lo > 0 && m.lo <= m.hi, `${a.id}: ${m.lo}..${m.hi}`) }
    if (a.proc) { procOk({ ...a.proc, value: a.proc.lo }, a.id); assert.ok(a.proc.lo > 0 && a.proc.lo <= a.proc.hi, `${a.id}: proc range`) }
  }
}, D.ASPECTS.length > 0)

// ---------- socketables, tempers ----------
check('35 gems: gem_<kind>_<grade>, values rise with grade, three valid modifiers', () => {
  uniq(D.GEMS, 'gem'); assert.equal(D.GEMS.length, 35)
  for (const kind of T.GEM_KINDS) {
    const last = { weapon: 0, armor: 0, jewelry: 0 }
    let lastReq = 0
    for (let grade = 1; grade <= 5; grade++) {
      const g = D.GEM_BY_ID[`gem_${kind}_${grade}`]
      assert.ok(g && g.kind === kind && g.grade === grade, `gem_${kind}_${grade}`)
      assert.ok(g.reqLevel >= lastReq && g.reqLevel <= 56, `${g.id}: reqLevel`); lastReq = g.reqLevel
      for (const k of ['weapon', 'armor', 'jewelry']) {
        modOk(g[k], g.id); assert.equal(g[k].when, undefined, `${g.id}.${k}: a gem is unconditional`)
        assert.ok(g[k].value > last[k], `${g.id}.${k} does not rise`); last[k] = g[k].value
      }
    }
  }
}, D.GEMS.length > 0)
check('glyphs: at least 12 rites and 12 invocations, prefixed ids, an invocation costs more than one rite gain', () => {
  uniq([...D.RITES, ...D.INVOCATIONS, ...D.GEMS], 'socketable')
  assert.ok(D.RITES.length >= 12 && D.INVOCATIONS.length >= 12, `${D.RITES.length} rites, ${D.INVOCATIONS.length} invocations`)
  for (const r of D.RITES) { assert.ok(r.id.startsWith('glyph_r_'), r.id); assert.ok(T.EVENT_IDS.includes(r.on) && r.gain > 0, r.id) }
  const maxGain = Math.max(...D.RITES.map((r) => r.gain))
  for (const i of D.INVOCATIONS) {
    assert.ok(i.id.startsWith('glyph_i_'), i.id); procOk({ on: 'kill', effect: i.effect, value: i.value, cooldown: i.cooldown }, i.id)
    assert.ok(i.effect !== 'offering' && i.cost > maxGain && i.value > 0, `${i.id}: cost ${i.cost}`)
  }
}, D.RITES.length > 0)
check('temper manuals: at least 18, 3 per category, pools of 3 or 4; 12 masterwork costs', () => {
  uniq(D.TEMPER_MANUALS, 'manual'); assert.ok(D.TEMPER_MANUALS.length >= 18, `${D.TEMPER_MANUALS.length} manuals`)
  for (const c of T.TEMPER_CATEGORIES) assert.ok(D.TEMPER_MANUALS.filter((m) => m.category === c).length >= 3, `fewer than 3 ${c} manuals`)
  for (const m of D.TEMPER_MANUALS) {
    assert.ok(m.pool.length >= 3 && m.pool.length <= 4, `${m.id}: pool ${m.pool.length}`)
    assert.ok(m.id.startsWith('manual_'), `${m.id}: a manual id starts with manual_ (it is also its inventory item id)`)
    assert.ok(m.slots.length > 0 && m.slots.every((s) => T.SLOTS.includes(s)), `${m.id}: slots`)
    for (const e of m.pool) { modOk(e, m.id); assert.ok(e.lo > 0 && e.lo <= e.hi, `${m.id}: ${e.lo}..${e.hi}`) }
  }
  assert.equal(D.MW_COST.length, 12)
  let lastGold = 0
  for (const c of D.MW_COST) {
    assert.ok(c.gold >= lastGold && c.gold > 0, 'masterwork gold must not fall'); lastGold = c.gold
    for (const id of Object.keys(c.mats)) assert.ok(T.MATERIAL_IDS.includes(id), `mw mat ${id}`)
  }
}, D.TEMPER_MANUALS.length > 0)

// ---------- labels ----------
check('every stat, condition, event, effect, material and rarity has display data; rarity colours differ', () => {
  for (const k of Object.keys(T.STAT_KEYS)) assert.ok(L.STAT_LABEL[k], `stat ${k}`)
  for (const k of T.COND_IDS) assert.ok(L.COND_LABEL[k], `cond ${k}`)
  for (const k of T.EVENT_IDS) assert.ok(L.EVENT_LABEL[k], `event ${k}`)
  for (const k of T.EFFECT_IDS) assert.ok(L.effectText(k, 5), `effect ${k}`)
  for (const k of T.MATERIAL_IDS) assert.ok(D.MATERIALS.some((m) => m.id === k), `material ${k}`)
  for (const r of T.RARITIES_ORDER) assert.ok(D.RARITY_COLORS[r] && D.SALVAGE_TIDESTONES[r] > 0, `rarity ${r}`)
  const hex = T.RARITIES_ORDER.map((r) => D.RARITY_COLORS[r].hex); assert.equal(new Set(hex).size, hex.length, 'two rarities share a colour')
})

// ---------- stat engine ----------
const item = (baseId, extra = {}) => ({ uid: 'x' + baseId, baseId, ilvl: 1, rarity: 'rare', affixes: [], ...extra })
check('a naked, unallocated character has every stat at 0 (the 0.18 floor)', () => {
  const a = S.computeStats({}, {}, 1)
  for (const [k, v] of Object.entries(a.stats)) assert.equal(v, 0, k)
  assert.equal(a.cond.length + a.procs.length + a.words.length, 0)
})
check('the cowrie set: its four uniques count, 2 and 4 piece bonuses apply, and no green cowrie item rolls', () => {
  const ids = ['cowrie_band', 'cowrie_vest', 'cowrie_bracers', 'cowrie_skirt']
  const worn = (n) => Object.fromEntries(ids.slice(0, n).map((id) => { const b = D.UNIQUE_BY_ID[id].baseId; return [D.BASE_BY_ID[b].slot, item(b, { rarity: 'unique', uniqueId: id })] }))
  const tiers = (n) => new Set(Object.values(S.computeStats(worn(n)).sources).flat().filter((x) => x.label?.startsWith('The Cowrie Tally')).map((x) => x.label))
  assert.deepEqual([1, 2, 3, 4].map((n) => tiers(n).size), [0, 1, 1, 2])
  let seed = 7
  const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  for (let n = 0; n < 4000; n++) assert.notEqual(G.rollItem({ ilvl: 60, slot: ['helm', 'chest', 'gloves', 'legs'][n % 4], kind: 'boss', magicFind: 500, rng })?.setId, 'cowrie')
})
check('a 0.18 item gives the same stats as before; only armour is new', () => {
  const it = item('c_mail', { affixes: [{ family: 'lifeInc', side: 'prefix', tier: 1, value: 5 }] })
  const a = S.computeStats({ chest: it }).stats
  near(a.lifeInc, D.BASE_BY_ID.c_mail.implicit.value + 5); assert.equal(a.armor, 16)
  assert.deepEqual(Object.entries(a).filter(([, v]) => v !== 0).map(([k]) => k).sort(), ['armor', 'lifeInc'])
})
check('attributes convert by ATTR_RULES and the weapon school main attribute adds damage', () => {
  const a = S.computeStats({}, { might: 50, grace: 10, lore: 20, resolve: 30 }, 1).stats
  near(a.armor, 55, 'Ironwood Frame (Might 20) adds 10% armour'); near(a.poiseDmg, 2.5); near(a.critChance, 0.2); near(a.parryWindow, 0.4)
  near(a.spirit, 34, 'Deep Well (Lore 20) adds 30'); near(a.skillDmg, 3); near(a.lifeInc, 3); near(a.healInc, 16.5, 'Sea Legs (Resolve 20) adds 12')
  near(a.dmgInc, 4, 'macana uses might') // 50 x 0.08
  near(S.computeStats({}, { might: 50 }, 0).stats.dmgInc, 0, 'the staff uses lore')
  assert.equal(S.attrPointsLeft({ level: 10, attrs: { might: 4, grace: 2 } }), 5)
})
check('armour reduction rises with armour, falls with area level and stops at 50%', () => {
  assert.equal(S.armorReduction(0, 1), 0)
  assert.ok(S.armorReduction(100, 1) > S.armorReduction(100, 60)); assert.ok(S.armorReduction(200, 30) > S.armorReduction(100, 30))
  assert.equal(S.armorReduction(1e9, 1), 0.5)
  assert.equal(S.itemArmor(item('c_mail', { ilvl: 51 })), 80)
})
check('a conditional modifier is outside the totals and counts only while its condition holds; caps apply after', () => {
  const agg = { ...S.computeStats({}), cond: [{ stat: 'dmgInc', value: 30, when: 'vsElite' }, { stat: 'critChance', value: 90, when: 'afterParry' }] }
  assert.deepEqual(S.resolveStats(agg, new Set()), agg.stats)
  assert.equal(S.resolveStats(agg, new Set(['vsElite'])).dmgInc, 30)
  assert.equal(S.resolveStats(agg, new Set(['afterParry'])).critChance, 75)
  assert.equal(S.resolveStats(agg, new Set(), [{ stat: 'dmgRed', value: 99 }]).dmgRed, 60)
})
check('masterwork multiplies an affix: +4% a rank, and +25% more for each crit on it', () => {
  const it = item('c_mail', { affixes: [{ family: 'lifeInc', side: 'prefix', tier: 1, value: 10 }], mw: { rank: 12, crits: [0, 0] } })
  near(S.computeStats({ chest: it }).stats.lifeInc, D.BASE_BY_ID.c_mail.implicit.value + 10 * 1.48 * 1.5)
})

// ---------- proc engine ----------
check('a proc fires on its event and respects its cooldown and chance', () => {
  const agg = { ...S.computeStats({}), procs: [{ key: 'a', name: 'A', proc: { on: 'kill', effect: 'heal', value: 3, cooldown: 5 } }, { key: 'b', name: 'B', proc: { on: 'hit', effect: 'fury', value: 10, chance: 0.5 } }] }
  const st = PR.newProcState()
  assert.deepEqual(PR.fireEvent(agg, st, 'kill', 0, () => 0).map((f) => f.effect), ['heal'])
  assert.equal(PR.fireEvent(agg, st, 'kill', 4, () => 0).length, 0)
  assert.equal(PR.fireEvent(agg, st, 'kill', 5, () => 0).length, 1)
  assert.equal(PR.fireEvent(agg, st, 'hit', 6, () => 0.6).length, 0); assert.equal(PR.fireEvent(agg, st, 'hit', 6, () => 0.4).length, 1)
})
check('a glyph word banks Offering from its rite and casts its invocation when the cost is met', () => {
  const word = { key: 'weapon:w', slot: 'weapon', rite: { id: 'glyph_r_t', name: 'R', tier: 1, on: 'hit', gain: 10 }, invocation: { id: 'glyph_i_t', name: 'I', tier: 1, cost: 25, effect: 'nova', value: 50, cooldown: 2 } }
  const agg = { ...S.computeStats({}), words: [word] }, st = PR.newProcState()
  assert.equal(PR.fireEvent(agg, st, 'hit', 0, Math.random).length, 0); assert.equal(PR.fireEvent(agg, st, 'hit', 0.1, Math.random).length, 0)
  const fired = PR.fireEvent(agg, st, 'hit', 0.2, Math.random)
  assert.deepEqual(fired.map((f) => [f.effect, f.value]), [['nova', 50]]); assert.equal(st.offering['weapon:w'], 5)
  for (let i = 0; i < 40; i++) PR.fireEvent(agg, st, 'hit', 0.3, Math.random) // the cooldown holds the cast; the bank stops at 3 casts
  assert.equal(st.offering['weapon:w'], 75)
})
check('timed buffs add their stats while they run and do not stack', () => {
  const st = PR.newProcState(); PR.addBuff(st, 'fury', 10, 0); PR.addBuff(st, 'fury', 20, 1); PR.addBuff(st, 'haste', 5, 1)
  assert.deepEqual(PR.activeBuffs(st, 2).map((m) => [m.stat, m.value]), [['dmgInc', 20], ['moveSpeed', 5], ['attackSpeed', 5]])
  assert.equal(PR.activeBuffs(st, 5.5).length, 0)
})

// ---------- generation sweep ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) }
const genSrc = fs.readFileSync(path.join(ROOT, 'src/game/items/generate.ts'), 'utf8')
check('60,000 drop rolls: every item validates; legs, legendaries, sockets and every base turn up', () => {
  const r = rng(7), seenBase = new Set(), count = {}
  let made = 0, socketed = 0, legs = 0, greater = 0
  for (let i = 0; i < 60000; i++) {
    const ilvl = 1 + Math.floor(r() * 73), slot = T.SLOTS[Math.floor(r() * T.SLOTS.length)]
    const it = G.rollItem({ ilvl, slot, kind: ['foot', 'elite', 'boss'][i % 3], magicFind: 0, rng: r })
    if (!it) continue
    made++
    const v = G.validateItem(it), base = D.BASE_BY_ID[it.baseId]
    assert.ok(v.ok, `invalid ${JSON.stringify(it)} -> ${v.reason}`)
    assert.ok(base.reqLevel <= ilvl, `${it.baseId} (level ${base.reqLevel}) at ilvl ${ilvl}`)
    seenBase.add(it.baseId); count[it.rarity] = (count[it.rarity] ?? 0) + 1
    if (it.sockets?.length) { socketed++; assert.ok(it.sockets.length <= (base.maxSockets ?? D.SOCKET_MAX[base.slot]), `${it.baseId}: sockets`); assert.ok(it.sockets.every((x) => x === null), 'a drop has empty sockets') }
    if (base.slot === 'legs') legs++
    if (it.affixes.some((a) => a.tier === 8)) { greater++; assert.ok(ilvl >= 60, `greater affix at ilvl ${ilvl}`) }
    if (it.rarity === 'legendary') {
      const asp = D.ASPECT_BY_ID[it.aspect?.id]
      assert.ok(asp && ilvl >= 6 && it.aspect.roll >= 0 && it.aspect.roll <= 1, `legendary without a legal aspect at ilvl ${ilvl}`)
      assert.ok(D.aspectSlots(asp).includes(base.slot === 'ring1' ? 'ring1' : base.slot), `${asp.id} on ${base.slot}`)
    } else assert.equal(it.aspect, undefined, `${it.rarity} with an aspect`)
  }
  assert.ok(legs > made * 0.05, `legs ${legs} of ${made}`); assert.ok(socketed > made * 0.04, `socketed ${socketed} of ${made}`)
  assert.ok(count.legendary > made * 0.004 && count.legendary < count.rare, `legendary ${count.legendary}, rare ${count.rare}, made ${made}`)
  assert.ok(greater > 20, `greater affixes ${greater}`)
  assert.equal(seenBase.size, D.BASES.length, `bases never rolled: ${D.BASES.filter((b) => !seenBase.has(b.id)).map((b) => b.id).slice(0, 12)}`)
}, basesLanded && D.ASPECTS.length > 0 && /sockets/.test(genSrc) && /aspect/.test(genSrc))

console.log(`armory-check: ${pass} passed, ${fail} failed, ${pending} pending`)
process.exit(fail ? 1 : 0)
