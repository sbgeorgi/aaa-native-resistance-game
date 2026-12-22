// Gear stat aggregation (SPEC2 §4.2, §15.4; 0.19 Armory). Pure. Combat and simulation read stats only through this file.
// Flat stats add. Percent stats add and are used as x(1 + total/100) at the consumer. Caps apply after the sum.
// 0.19: attributes convert into stats (ATTR_RULES), armour reduces hits (armorReduction), and a modifier may be conditional
// (StatMod.when): aggregateStats keeps those apart and resolveStats adds the ones whose condition holds right now.
import { weapons } from '../catalog'
import { BOARD } from '../skills'
import { MAGIC_FIND_CAP, WEAPON_ILVL_SCALE } from '../progression'
import {
  AFFIX_FAMILY_BY_ID, ASPECT_BY_ID, BASE_BY_ID, EMBER_LINE_BY_ID, GEM_BY_ID, INVOCATION_BY_ID, MANUAL_BY_ID, RITE_BY_ID, SETS, UNIQUE_BY_ID,
  socketKind, valueRange,
} from './data'
import {
  ATTR_KEYS, SLOTS, STAT_KEYS,
  type AffixFamilyDef, type AffixRoll, type AspectDef, type AttrKey, type CondId, type HookId, type InvocationDef, type ItemInstance,
  type MoreClass, type MoreEntry, type Proc, type RiteDef, type SkillId, type Slot, type StatKey, type StatMod,
} from './types'

export type Stats = Readonly<Record<StatKey, number>>
export type CondMod = StatMod & { when: CondId }
export interface ProcSource { key: string; name: string; proc: Proc } // key is unique per worn source (cooldowns are kept per key)
export interface GlyphWord { key: string; slot: Slot; rite: RiteDef; invocation: InvocationDef }
export interface StatSource { label: string; value: number; when?: CondId } // one line of the stat sheet's breakdown
export interface Aggregate {
  stats: Stats                                   // unconditional totals, capped (what the 0.18 consumers read)
  hooks: ReadonlySet<HookId>
  raw: Stats                                     // the same totals before caps (resolveStats adds to these)
  cond: readonly CondMod[]                       // conditional modifiers, not in stats
  procs: readonly ProcSource[]                   // from uniques, aspects and full sets
  words: readonly GlyphWord[]                    // active glyph words, at most GLYPH_WORD_MAX
  attrs: Readonly<Record<AttrKey, number>>       // allocated + gear
  sources: Readonly<Partial<Record<StatKey, readonly StatSource[]>>>
  more: readonly MoreEntry[]                     // 0.24: dmgMore entries by class; moreMult picks the winners (never in sum)
  tenets: readonly TenetUse[]                    // 0.24: every worn tenet roll; a duplicate of a higher roll is inactive (greyed)
}
export interface TenetUse { family: string; slot: Slot; value: number; active: boolean }
type Equipped = Partial<Record<Slot, ItemInstance>>
type Attrs = Partial<Record<AttrKey, number>>

// §4.2 rule 2 caps, plus the M3 magic-find cap.
export const CAPS: Partial<Record<StatKey, number>> = {
  critChance: 75, dmgRed: 60, blockMit: 60, parryWindow: 100, attackSpeed: 50,
  moveSpeed: 40, staminaCostRed: 40, spiritCostRed: 40, magicFind: MAGIC_FIND_CAP, cooldownRed: 40,
  skillCrit: 60, areaInc: 60, dodgeWindow: 50, spiritRegen: 100, execute: 15, riposteCrit: 100, // 0.24 (spec 2.1)
}

// ---------- the more layer (0.24, spec 2.3) ----------
// A dmgMore entry belongs to a class. Per class only the highest positive entry counts (itself held at the class cap); a negative entry always
// counts. The classes multiply, then the product is held at MORE_CAP, then the penalties apply.
export const MORE_CLASS_CAP: Readonly<Record<MoreClass, number>> = { weapon: 40, gear: 25, set: 20, board: 45, skill: 12, attr: 5 }
export const MORE_CAP = 3.0
// flags: the conditions that hold now; skill: the skill being struck with (absent = a plain strike, so skill-bound entries do not count)
export function moreMult(more: readonly MoreEntry[], flags: ReadonlySet<CondId>, skill?: SkillId): number {
  const best: Partial<Record<MoreClass, number>> = {}
  let penalty = 1
  for (const e of more) {
    if (e.when && !flags.has(e.when)) continue
    if (e.skill && e.skill !== skill) continue
    if (e.value < 0) penalty *= 1 + e.value / 100
    else best[e.cls] = Math.max(best[e.cls] ?? 0, Math.min(e.value, MORE_CLASS_CAP[e.cls]))
  }
  let product = 1
  for (const v of Object.values(best)) product *= 1 + v / 100
  return Math.min(MORE_CAP, product) * penalty
}
// The class entries that win and those that lose, for the stat sheet: the entries beaten by a higher one of their class are `beaten`.
export function moreBreakdown(more: readonly MoreEntry[], flags: ReadonlySet<CondId>, skill?: SkillId): Array<MoreEntry & { beaten: boolean }> {
  const live = more.filter((e) => (!e.when || flags.has(e.when)) && (!e.skill || e.skill === skill))
  const top: Partial<Record<MoreClass, MoreEntry>> = {}
  for (const e of live) if (e.value > 0 && (!top[e.cls] || e.value > (top[e.cls] as MoreEntry).value)) top[e.cls] = e
  return live.map((e) => ({ ...e, beaten: e.value > 0 && top[e.cls] !== e }))
}
const NO_FLAGS: ReadonlySet<CondId> = new Set()
// Whether a unique is worn: the Mythic signatures in combat.ts ask by id (combat never reads items itself)
export const wearsUnique = (equipped: Equipped, id: string) => Object.values(equipped).some((i) => i?.uniqueId === id)

// ---------- 0.19 rules (numbers live here so the checks and the stat sheet read one source) ----------
// What one attribute point gives. The weapon school's main attribute also gives MAIN_ATTR_DMG % damage a point.
export const ATTR_RULES: Readonly<Record<AttrKey, readonly { stat: StatKey; per: number }[]>> = {
  might: [{ stat: 'armor', per: 1 }, { stat: 'poiseDmg', per: 0.05 }, { stat: 'life', per: 2 }],
  grace: [{ stat: 'critChance', per: 0.02 }, { stat: 'parryWindow', per: 0.04 }, { stat: 'dodgeWindow', per: 0.05 }, { stat: 'attackSpeed', per: 0.02 }],
  lore: [{ stat: 'spirit', per: 0.2 }, { stat: 'skillDmg', per: 0.15 }, { stat: 'areaInc', per: 0.12 }, { stat: 'skillCrit', per: 0.03 }],
  resolve: [{ stat: 'lifeInc', per: 0.1 }, { stat: 'healInc', per: 0.15 }, { stat: 'lifeRegen', per: 0.25 }, { stat: 'dmgRed', per: 0.03 }],
}
// At 20, 40 and 60 points of one attribute (allocated + gear). A modifier with `main` counts only when that attribute is the weapon's main one;
// a more entry (dmgMore) is class attr. Names are display only.
export interface Awakening { at: number; name: string; mods: readonly (StatMod & { main?: true })[] }
export const AWAKENINGS: Readonly<Record<AttrKey, readonly [Awakening, Awakening, Awakening]>> = {
  might: [
    { at: 20, name: 'Ironwood Frame', mods: [{ stat: 'armorInc', value: 10 }] },
    { at: 40, name: 'Breakwater', mods: [{ stat: 'poiseDmg', value: 15, when: 'guarding' }, { stat: 'dmgRed', value: 4, when: 'guarding' }] },
    { at: 60, name: 'Undertow Weight', mods: [{ stat: 'dmgMore', value: 5, more: true, main: true }] },
  ],
  grace: [
    { at: 20, name: 'Keen Eye', mods: [{ stat: 'critChance', value: 3 }] },
    { at: 40, name: 'Quick Water', mods: [{ stat: 'attackSpeed', value: 6, when: 'afterDodge' }] },
    { at: 60, name: 'Gale Line', mods: [{ stat: 'dmgMore', value: 5, more: true, main: true }] },
  ],
  lore: [
    { at: 20, name: 'Deep Well', mods: [{ stat: 'spirit', value: 30 }] },
    { at: 40, name: 'Slack Water', mods: [{ stat: 'cooldownRed', value: 5 }] },
    { at: 60, name: 'Far Sight', mods: [{ stat: 'dmgMore', value: 5, more: true, main: true }] },
  ],
  resolve: [
    { at: 20, name: 'Sea Legs', mods: [{ stat: 'healInc', value: 12 }] },
    { at: 40, name: 'Stout Hull', mods: [{ stat: 'lifeInc', value: 10 }] },
    { at: 60, name: 'Low Tide Grit', mods: [{ stat: 'dmgRed', value: 5, when: 'wounded' }] },
  ],
}
export const MAIN_ATTR_DMG = 0.08
// catalog weapons order: Tidecall Staff, Macana, Azagaya, Guayacán Bow, Pedernal, Sunfire Atlatl, Toledo Sabre
export const SCHOOL_ATTR: readonly AttrKey[] = ['lore', 'might', 'grace', 'grace', 'grace', 'lore', 'might']
export const ATTR_LABEL: Readonly<Record<AttrKey, string>> = { might: 'Might', grace: 'Grace', lore: 'Lore', resolve: 'Resolve' }
// 0.24: one point a level, and a bonus point at every fifth level: 0, 20, 30 and 71 at levels 1, 18, 26 and 60. Only ever rises, so no save goes over.
export const attrPointsTotal = (level: number) => Math.max(0, level - 1) + Math.floor(Math.max(0, level) / 5)
export const attrPointsLeft = (j: { level: number; attrs?: Attrs }) =>
  attrPointsTotal(j.level) - ATTR_KEYS.reduce((n, k) => n + (j.attrs?.[k] ?? 0), 0)

export const GLYPH_WORD_MAX = 2
export const MW_MAX_RANK = 12
export const MW_RANK_PCT = 4   // each masterwork rank: +4% to every rolled affix and temper
export const MW_CRIT_PCT = 25  // ranks 4, 8 and 12 boost one affix by a further 25%
export const ASPECT_AMULET_MULT = 1.5

// Base quality (bq, 0..1) scales a weapon's power or an armour piece's armour by 0.90..1.10. Absent reads 0.5, which is exactly x1.00,
// so no item from before bq existed changes.
const bqMult = (bq: number | undefined) => 0.9 + 0.2 * Math.min(1, Math.max(0, bq ?? 0.5))
// Armour of one item: its base's armour grown 8% an item level, then by its base quality.
export function itemArmor(item: ItemInstance): number {
  const a = BASE_BY_ID[item.baseId]?.armor ?? 0
  return a ? Math.round(a * (1 + 0.08 * (item.ilvl - 1)) * bqMult(item.bq)) : 0
}
// Power of the weapon school in hand: the catalog power grown WEAPON_ILVL_SCALE an item level above 1, times base quality. No weapon item
// (a bare hand) reads item level 1, bq 0.5: the catalog number itself.
export function weaponPower(item: ItemInstance | undefined, school: number): number {
  return (weapons[school]?.power ?? 0) * (1 + WEAPON_ILVL_SCALE * ((item?.ilvl ?? 1) - 1)) * bqMult(item?.bq)
}
// Share of a land hit that armour removes, at the fight's area level. Capped at half.
export function armorReduction(armor: number, areaLevel: number): number {
  return armor <= 0 ? 0 : Math.min(0.5, armor / (armor + 160 + 12 * Math.max(1, areaLevel)))
}
// Value of affix or temper `index` after masterwork.
export function mwMult(item: ItemInstance, index: number): number {
  const mw = item.mw
  if (!mw) return 1
  return (1 + (MW_RANK_PCT * mw.rank) / 100) * (1 + (MW_CRIT_PCT * mw.crits.filter((c) => c === index).length) / 100)
}
const round2 = (x: number) => Math.round(x * 100) / 100
export const lerp = (lo: number, hi: number, t: number) => round2(lo + (hi - lo) * Math.min(1, Math.max(0, t)))
// The rolled numbers of an aspect on a slot: its mods in order, then its proc value. The amulet multiplies them.
export function aspectValues(def: AspectDef, roll: number, slot: Slot): number[] {
  const k = slot === 'amulet' ? ASPECT_AMULET_MULT : 1
  return [...(def.mods ?? []).map((m) => round2(lerp(m.lo, m.hi, roll) * k)), ...(def.proc ? [round2(lerp(def.proc.lo, def.proc.hi, roll) * k)] : [])]
}
// The glyph word an item's sockets spell: exactly one rite and one invocation.
export function glyphWord(item: ItemInstance): { rite: RiteDef; invocation: InvocationDef } | null {
  const ids = (item.sockets ?? []).filter((s): s is string => !!s)
  const rites = ids.map((id) => RITE_BY_ID[id]).filter(Boolean)
  const invs = ids.map((id) => INVOCATION_BY_ID[id]).filter(Boolean)
  return rites.length === 1 && invs.length === 1 ? { rite: rites[0], invocation: invs[0] } : null
}

// Every fixed and rolled modifier one item gives where it is worn, with a label for the stat sheet. Hooks, procs and set
// bonuses are not in here. The tooltip, the comparison and the aggregate all read this.
export function itemMods(item: ItemInstance, slot: Slot): Array<StatMod & { label: string }> {
  const base = BASE_BY_ID[item.baseId]
  if (!base) return [] // unknown base: sanitize quarantines it; never throw in combat
  const out: Array<StatMod & { label: string }> = []
  const name = base.name
  const imp = base.implicit
  if (imp && imp.kind === 'stat') out.push({ stat: imp.stat, value: imp.value, label: name }) // weaponPower is read from the catalog
  for (const m of base.extra ?? []) out.push({ ...m, label: name })
  const armor = itemArmor(item)
  if (armor) out.push({ stat: 'armor', value: armor, label: name })
  item.affixes.forEach((a, i) => {
    const fam = AFFIX_FAMILY_BY_ID[a.family]
    // a tenet is not a plain modifier: computeStats applies it (highest roll only, bridges, procs)
    if (fam?.stat && fam.group !== 'tenet') out.push({ stat: fam.stat, value: round2(a.value * mwMult(item, i)), ...(fam.when ? { when: fam.when } : {}), label: name })
  })
  ;(item.tempers ?? []).forEach((t, i) => {
    const e = MANUAL_BY_ID[t.manual]?.pool[t.index]
    if (e) out.push({ stat: e.stat, value: round2(t.value * mwMult(item, item.affixes.length + i)), ...(e.when ? { when: e.when } : {}), label: `${name} (tempered)` })
  })
  for (const m of uniqueMods(item)) out.push({ ...m, label: UNIQUE_BY_ID[item.uniqueId as string].name })
  const ember = item.brand?.line ? EMBER_LINE_BY_ID[item.brand.line] : undefined
  if (ember) for (const m of ember.mods) out.push({ ...m, label: `${ember.name} (branded)` })
  const asp = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined
  if (asp && item.aspect) {
    const vals = aspectValues(asp, item.aspect.roll, slot)
    ;(asp.mods ?? []).forEach((m, i) => out.push({ stat: m.stat, value: vals[i], ...(m.when ? { when: m.when } : {}), ...(m.more ? { more: true as const } : {}), label: asp.name }))
  }
  for (const id of item.sockets ?? []) {
    const gem = id ? GEM_BY_ID[id] : undefined // a glyph in a socket gives no modifier; it acts through its word
    if (gem) out.push({ ...gem[socketKind(slot)], label: gem.name })
  }
  return out.map(wholeAttr)
}
// attributes are whole points: a masterworked +Resolve roll rounds here, so the tooltip and the total agree
const wholeAttr = <M extends StatMod>(m: M): M => ((ATTR_KEYS as readonly string[]).includes(m.stat) ? { ...m, value: Math.round(m.value) } : m)
// A unique's modifiers as this copy rolled them: what itemMods adds up and what the tooltip prints.
export function uniqueMods(item: ItemInstance): StatMod[] {
  let k = 0 // a ranged mod reads the item's next uRolls entry; absent reads 0.5
  return (item.uniqueId ? (UNIQUE_BY_ID[item.uniqueId]?.mods ?? []) : []).map(({ lo, hi, ...m }) =>
    wholeAttr({ ...m, value: lo !== undefined && hi !== undefined ? lerp(lo, hi, item.uRolls?.[k++] ?? 0.5) : m.value }))
}

// Pure, uncached. Used directly by compareItemWithEquipped so it never sees a stale memo.
// currents: the owned path nodes of the Currents board (their mods and procs count like gear; their more entries are class board).
export function computeStats(equipped: Equipped, allocated: Attrs = {}, weapon?: number, currents: readonly number[] = []): Aggregate {
  const sum = Object.fromEntries(Object.keys(STAT_KEYS).map((k) => [k, 0])) as Record<StatKey, number>
  const sources: Partial<Record<StatKey, StatSource[]>> = {}
  const hooks = new Set<HookId>()
  const cond: CondMod[] = []
  const procs: ProcSource[] = []
  const words: GlyphWord[] = []
  const more: MoreEntry[] = []
  const worn: Record<string, Set<string>> = {}
  const add = (m: StatMod, label: string, cls: MoreClass = 'gear') => {
    if (!m.value) return
    ;(sources[m.stat] ??= []).push({ label, value: m.value, ...(m.when ? { when: m.when } : {}) })
    if (m.more) more.push({ cls, source: label, value: m.value, ...(m.when ? { when: m.when } : {}) })
    else if (m.when) cond.push(m as CondMod)
    else sum[m.stat] += m.value
  }
  // Tenets: the highest roll of each family counts; a second copy is listed but inactive (spec 3.5 rule 1).
  const tenetRolls: Array<{ fam: AffixFamilyDef; slot: Slot; value: number }> = []
  for (const slot of SLOTS) {
    const item = equipped[slot]
    if (!item || !BASE_BY_ID[item.baseId]) continue
    item.affixes.forEach((a, i) => {
      const fam = AFFIX_FAMILY_BY_ID[a.family]
      if (fam?.group === 'tenet') tenetRolls.push({ fam, slot, value: round2(a.value * mwMult(item, i)) })
    })
  }
  const topRoll: Record<string, number> = {}
  for (const t of tenetRolls) topRoll[t.fam.id] = Math.max(topRoll[t.fam.id] ?? 0, t.value)
  const seenTenet = new Set<string>()
  const tenets: TenetUse[] = tenetRolls.map((t) => {
    const active = t.value === topRoll[t.fam.id] && !seenTenet.has(t.fam.id)
    if (active) seenTenet.add(t.fam.id)
    return { family: t.fam.id, slot: t.slot, value: t.value, active }
  })
  tenetRolls.forEach((t, i) => {
    if (!tenets[i].active) return
    const { fam, slot, value } = t
    const name = fam.label ?? fam.id
    if (fam.proc) {
      const p = fam.proc
      const proc: Proc = p.roll === 'chance'
        ? { on: p.on, effect: p.effect, value: p.fixed, chance: Math.min(1, value / 100), ...(p.cooldown ? { cooldown: p.cooldown } : {}) }
        : { on: p.on, effect: p.effect, value: fam.kind === 'tenths' ? round2(value / 10) : value, ...(p.cooldown ? { cooldown: p.cooldown } : {}) }
      procs.push({ key: `${slot}:t:${fam.id}`, name, proc })
    }
  })
  const worn1 = new Set<string>() // unique ids already counted: a unique's rule applies once, even worn twice
  for (const slot of SLOTS) {
    const item = equipped[slot]
    if (!item || !BASE_BY_ID[item.baseId]) continue
    for (const m of itemMods(item, slot)) add(m, m.label, slot === 'weapon' ? 'weapon' : 'gear')
    const uniq = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined
    if (uniq && !worn1.has(uniq.id)) {
      worn1.add(uniq.id)
      if (uniq.hook) hooks.add(uniq.hook)
      ;(uniq.procs ?? []).forEach((proc, i) => procs.push({ key: `${slot}:u${i}`, name: uniq.name, proc }))
    }
    const asp = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined
    if (asp?.proc && item.aspect) {
      const value = aspectValues(asp, item.aspect.roll, slot)[asp.mods?.length ?? 0]
      procs.push({ key: `${slot}:a`, name: asp.name, proc: { on: asp.proc.on, effect: asp.proc.effect, value, chance: asp.proc.chance, cooldown: asp.proc.cooldown } })
    }
    const word = glyphWord(item)
    if (word && words.length < GLYPH_WORD_MAX) words.push({ key: `${slot}:w`, slot, ...word })
    if (item.setId) (worn[item.setId] ??= new Set()).add(item.baseId)
  }
  for (const set of SETS) {
    const pieces = worn[set.id]?.size ?? 0
    const n = pieces && pieces + Number(worn1.has('m_firstcanoe')) // Ring of the First Canoe: one more piece of every set worn
    if (n >= 2) for (const m of set.twoPiece) add(m, `${set.name} (2)`, 'set')
    if (n >= 3) for (const m of set.threePiece) add(m, `${set.name} (3)`, 'set') // cumulative with twoPiece (data.ts)
    if (n >= 5) for (const m of set.fivePiece ?? []) add(m, `${set.name} (5)`, 'set')
    if (n >= set.allowedBases.length) (set.capstone ?? []).forEach((proc, i) => procs.push({ key: `set:${set.id}:${i}`, name: set.name, proc }))
  }
  // Stat tenets (execute, riposteCrit): the winning roll as a plain modifier.
  tenetRolls.forEach((t, i) => {
    if (tenets[i].active && t.fam.stat && !t.fam.proc && !t.fam.bridge) add({ stat: t.fam.stat, value: t.value }, t.fam.label ?? t.fam.id)
  })
  for (const id of currents) {
    const n = BOARD[id]
    if (!n || n.pool !== 'path') continue
    for (const m of n.mods ?? []) add(m, n.name, 'board')
    if (n.proc) procs.push({ key: `node:${id}`, name: n.name, proc: n.proc })
    if (n.skill?.mod.dmgMore) more.push({ cls: 'board', source: n.name, value: n.skill.mod.dmgMore, skill: n.skill.skill })
  }
  // Attributes: allocated points plus gear, then converted. An attribute modifier is never conditional (armory-check).
  const attrs = Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.max(0, Math.floor(allocated[k] ?? 0)) + sum[k]])) as Record<AttrKey, number>
  for (const k of ATTR_KEYS) {
    if (allocated[k]) (sources[k] ??= []).unshift({ label: 'Allocated', value: Math.floor(allocated[k] as number) })
    if (!attrs[k]) continue
    sum[k] = attrs[k]
    for (const r of ATTR_RULES[k]) add({ stat: r.stat, value: round2(attrs[k] * r.per) }, ATTR_LABEL[k])
  }
  const main = weapon !== undefined ? SCHOOL_ATTR[weapon] : undefined
  if (main && attrs[main]) add({ stat: 'dmgInc', value: round2(attrs[main] * MAIN_ATTR_DMG) }, `${ATTR_LABEL[main]} (weapon attribute)`)
  // Awakenings read the attribute totals after gear
  for (const k of ATTR_KEYS)
    for (const aw of AWAKENINGS[k])
      if (attrs[k] >= aw.at) for (const { main: needsMain, ...m } of aw.mods) if (!needsMain || main === k) add(m, `${ATTR_LABEL[k]} ${aw.at}: ${aw.name}`, 'attr')
  sum.armor = Math.round(sum.armor * (1 + sum.armorInc / 100))
  // Bridges (spec 3.5 rule 3): every one reads the sums as they stand here and none reads another's output. Capped stats are read at their cap.
  const pre = { ...sum }
  const read = (k: StatKey) => Math.min(pre[k], CAPS[k] ?? Infinity)
  tenetRolls.forEach((t, i) => {
    const b = t.fam.bridge
    if (!tenets[i].active || !b) return
    const from = b.from === 'topAttr' ? Math.max(...ATTR_KEYS.map((k) => attrs[k])) : read(b.from)
    add({ stat: b.to, value: round2((t.value * from) / b.per) }, t.fam.label ?? t.fam.id)
  })
  sum.dmgMore = round2((moreMult(more, NO_FLAGS) - 1) * 100)
  const raw = Object.freeze({ ...sum })
  for (const k of Object.keys(CAPS) as StatKey[]) sum[k] = Math.min(sum[k], CAPS[k] as number)
  return { stats: Object.freeze(sum), hooks, raw, cond, procs, words, attrs, sources, more, tenets }
}

// Stats right now: the totals plus every conditional modifier whose condition is in `flags`, plus timed buffs, then caps.
// armorInc from a condition or buff is applied to the armour total again here.
export function resolveStats(agg: Aggregate, flags: ReadonlySet<CondId>, buffs: readonly StatMod[] = []): Stats {
  const live = agg.cond.filter((m) => flags.has(m.when))
  const liveMore = agg.more.some((m) => m.when && flags.has(m.when))
  if (!live.length && !buffs.length && !liveMore) return agg.stats
  const sum = { ...agg.raw } as Record<StatKey, number>
  const baseArmor = sum.armorInc > -100 ? sum.armor / (1 + sum.armorInc / 100) : sum.armor
  let flatArmor = 0
  for (const m of [...live, ...buffs]) {
    if (m.stat === 'armor') flatArmor += m.value
    else sum[m.stat] += m.value
  }
  sum.armor = Math.round((baseArmor + flatArmor) * (1 + sum.armorInc / 100))
  if (liveMore) sum.dmgMore = round2((moreMult(agg.more, flags) - 1) * 100)
  for (const k of Object.keys(CAPS) as StatKey[]) sum[k] = Math.min(sum[k], CAPS[k] as number)
  return sum
}

// Memo keyed on the journey object. A hit needs the same equipped-map object AND the same gearVersion AND weapon school.
// Mutators replace the equipped map (never edit an item in place) and bump gearVersion (attribute allocation included).
type Memoable = { equipped: Equipped; level: number; gearVersion: number; attrs?: Attrs; weapon?: number; currents?: number[] }
const memo = new WeakMap<object, { equipped: Equipped; gearVersion: number; weapon: number | undefined; result: Aggregate }>()

export function aggregateStats(j: Memoable): Aggregate {
  const hit = memo.get(j)
  if (hit && hit.equipped === j.equipped && hit.gearVersion === j.gearVersion && hit.weapon === j.weapon) return hit.result
  const result = computeStats(j.equipped, j.attrs, j.weapon, j.currents)
  memo.set(j, { equipped: j.equipped, gearVersion: j.gearVersion, weapon: j.weapon, result })
  return result
}

// The tenet families a slot wears that do not count (a higher roll of the same tenet is worn elsewhere)
export const idleTenets = (equipped: Equipped, slot: Slot): ReadonlySet<string> =>
  new Set(computeStats(equipped).tenets.filter((t) => t.slot === slot && !t.active).map((t) => t.family))

// Ring bases fit ring1 or ring2: take the first empty ring, else ring1.
export function targetSlot(equipped: Equipped, item: ItemInstance): Slot {
  const base = BASE_BY_ID[item.baseId]
  if (base.slot !== 'ring1') return base.slot
  return !equipped.ring1 ? 'ring1' : !equipped.ring2 ? 'ring2' : 'ring1'
}

// Port of B stats.ts:215 compareItemWithEquipped: stat deltas if `item` replaced what `slot` holds (default: the slot it would take,
// pass ring2 to compare against the second ring). Never reads .affixes in combat. Conditional modifiers are not in the deltas.
export function compareItemWithEquipped(
  j: { equipped: Equipped; attrs?: Attrs; weapon?: number; currents?: number[] },
  item: ItemInstance,
  slot: Slot = targetSlot(j.equipped, item),
): Array<{ stat: StatKey; delta: number }> {
  const before = computeStats(j.equipped, j.attrs, j.weapon, j.currents).stats
  const after = computeStats({ ...j.equipped, [slot]: item }, j.attrs, j.weapon, j.currents).stats
  return (Object.keys(STAT_KEYS) as StatKey[])
    .map((stat) => ({ stat, delta: round2(after[stat] - before[stat]) }))
    .filter((d) => d.delta !== 0)
}

// Headline numbers of the character screen. power = the weapon school's catalog power.
export function headline(stats: Stats, power: number, maxLife: number): { attack: number; armor: number; life: number } {
  const crit = 1 + (Math.min(stats.critChance, CAPS.critChance as number) / 100) * ((50 + stats.critDamage) / 100)
  return {
    attack: Math.round(power * (1 + stats.dmgInc / 100) * (1 + stats.dmgMore / 100) * crit * (1 + stats.attackSpeed / 100) * 10),
    armor: Math.round(stats.armor),
    life: Math.round(maxLife),
  }
}
// ---------- 0.24 roll quality ----------
// Where an affix value sits inside its own tier range, 0..1 (a branded overroll clamps to 1; an unknown family or tier reads 0).
export function rollQuality(a: AffixRoll): number {
  const fam = AFFIX_FAMILY_BY_ID[a.family]
  const r = fam ? valueRange(fam, a.tier) : null
  return r && r[1] > r[0] ? Math.min(1, Math.max(0, (a.value - r[0]) / (r[1] - r[0]))) : 0
}
// Tier plus roll quality, 1.0 .. 9.0. Continuous across tiers because the tier ranges abut: a perfect tier 5 equals a bottom tier 6.
export const affixLevel = (a: AffixRoll): number => a.tier + rollQuality(a)
// Mean of every roll the item carries (affixes, aspect roll, base quality), 0..100
export function itemPerfection(item: ItemInstance): number {
  const rolls = [...item.affixes.map(rollQuality), ...(item.aspect ? [item.aspect.roll] : []), item.bq ?? 0.5]
  return Math.round((100 * rolls.reduce((s, x) => s + x, 0)) / rolls.length)
}
// An ancestral whose every affix rolled in the top 15% of its range. Derived, never stored.
export const isSovereign = (item: ItemInstance): boolean =>
  item.rarity === 'ancestral' && item.affixes.length > 0 && item.affixes.every((a) => rollQuality(a) >= 0.85)
const RARITY_POWER = { normal: 0, magic: 10, rare: 25, legendary: 45, set: 50, unique: 60, ancestral: 75 } as const
const MYTHIC_POWER = 95
// One number to rank an item by in the grid (D4 "item power"): item level, rarity, how well every affix rolled, masterwork, tempers, base quality.
export function itemPower(item: ItemInstance): number {
  const r = item.uniqueId && UNIQUE_BY_ID[item.uniqueId]?.mythic ? MYTHIC_POWER : (RARITY_POWER[item.rarity] ?? 0)
  const affixes = item.affixes.reduce((s, a) => s + affixLevel(a), 0)
  return (
    8 * item.ilvl + r + Math.round(4 * affixes) + Math.round(10 * (item.aspect?.roll ?? 0)) + 5 * (item.mw?.rank ?? 0) +
    4 * (item.tempers?.length ?? 0) + Math.round(8 * (2 * (item.bq ?? 0.5) - 1))
  )
}
