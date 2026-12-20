// Gear stat aggregation (SPEC2 §4.2, §15.4; 0.19 Armory). Pure. Combat and simulation read stats only through this file.
// Flat stats add. Percent stats add and are used as x(1 + total/100) at the consumer. Caps apply after the sum.
// 0.19: attributes convert into stats (ATTR_RULES), armour reduces hits (armorReduction), and a modifier may be conditional
// (StatMod.when): aggregateStats keeps those apart and resolveStats adds the ones whose condition holds right now.
import { MAGIC_FIND_CAP } from '../progression'
import {
  AFFIX_FAMILY_BY_ID, ASPECT_BY_ID, BASE_BY_ID, GEM_BY_ID, INVOCATION_BY_ID, MANUAL_BY_ID, RITE_BY_ID, SETS, UNIQUE_BY_ID,
  socketKind,
} from './data'
import {
  ATTR_KEYS, SLOTS, STAT_KEYS,
  type AspectDef, type AttrKey, type CondId, type HookId, type InvocationDef, type ItemInstance, type Proc, type RiteDef, type Slot,
  type StatKey, type StatMod,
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
}
type Equipped = Partial<Record<Slot, ItemInstance>>
type Attrs = Partial<Record<AttrKey, number>>

// §4.2 rule 2 caps, plus the M3 magic-find cap.
export const CAPS: Partial<Record<StatKey, number>> = {
  critChance: 75, dmgRed: 60, blockMit: 60, parryWindow: 100, attackSpeed: 50,
  moveSpeed: 40, staminaCostRed: 40, spiritCostRed: 40, magicFind: MAGIC_FIND_CAP, cooldownRed: 40,
}

// ---------- 0.19 rules (numbers live here so the checks and the stat sheet read one source) ----------
// What one attribute point gives. The weapon school's main attribute also gives MAIN_ATTR_DMG % damage a point.
export const ATTR_RULES: Readonly<Record<AttrKey, readonly { stat: StatKey; per: number }[]>> = {
  might: [{ stat: 'armor', per: 1 }, { stat: 'poiseDmg', per: 0.05 }],
  grace: [{ stat: 'critChance', per: 0.02 }, { stat: 'parryWindow', per: 0.04 }],
  lore: [{ stat: 'spirit', per: 0.2 }, { stat: 'skillDmg', per: 0.15 }],
  resolve: [{ stat: 'lifeInc', per: 0.1 }, { stat: 'healInc', per: 0.15 }],
}
export const MAIN_ATTR_DMG = 0.08
// catalog weapons order: Tidecall Staff, Macana, Azagaya, Guayacán Bow, Pedernal, Sunfire Atlatl, Toledo Sabre
export const SCHOOL_ATTR: readonly AttrKey[] = ['lore', 'might', 'grace', 'grace', 'grace', 'lore', 'might']
export const ATTR_LABEL: Readonly<Record<AttrKey, string>> = { might: 'Might', grace: 'Grace', lore: 'Lore', resolve: 'Resolve' }
export const attrPointsTotal = (level: number) => Math.max(0, level - 1)
export const attrPointsLeft = (j: { level: number; attrs?: Attrs }) =>
  attrPointsTotal(j.level) - ATTR_KEYS.reduce((n, k) => n + (j.attrs?.[k] ?? 0), 0)

export const GLYPH_WORD_MAX = 2
export const MW_MAX_RANK = 12
export const MW_RANK_PCT = 4   // each masterwork rank: +4% to every rolled affix and temper
export const MW_CRIT_PCT = 25  // ranks 4, 8 and 12 boost one affix by a further 25%
export const ASPECT_AMULET_MULT = 1.5

// Armour of one item: its base's armour grown 8% an item level.
export function itemArmor(item: ItemInstance): number {
  const a = BASE_BY_ID[item.baseId]?.armor ?? 0
  return a ? Math.round(a * (1 + 0.08 * (item.ilvl - 1))) : 0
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
    if (fam) out.push({ stat: fam.stat, value: round2(a.value * mwMult(item, i)), ...(fam.when ? { when: fam.when } : {}), label: name })
  })
  ;(item.tempers ?? []).forEach((t, i) => {
    const e = MANUAL_BY_ID[t.manual]?.pool[t.index]
    if (e) out.push({ stat: e.stat, value: round2(t.value * mwMult(item, item.affixes.length + i)), ...(e.when ? { when: e.when } : {}), label: `${name} (tempered)` })
  })
  const uniq = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined
  if (uniq) for (const m of uniq.mods) out.push({ ...m, label: uniq.name })
  const asp = item.aspect ? ASPECT_BY_ID[item.aspect.id] : undefined
  if (asp && item.aspect) {
    const vals = aspectValues(asp, item.aspect.roll, slot)
    ;(asp.mods ?? []).forEach((m, i) => out.push({ stat: m.stat, value: vals[i], ...(m.when ? { when: m.when } : {}), label: asp.name }))
  }
  for (const id of item.sockets ?? []) {
    const gem = id ? GEM_BY_ID[id] : undefined // a glyph in a socket gives no modifier; it acts through its word
    if (gem) out.push({ ...gem[socketKind(slot)], label: gem.name })
  }
  // attributes are whole points: a masterworked +Resolve roll rounds here, so the tooltip and the total agree
  return out.map((m) => ((ATTR_KEYS as readonly string[]).includes(m.stat) ? { ...m, value: Math.round(m.value) } : m))
}

// Pure, uncached. Used directly by compareItemWithEquipped so it never sees a stale memo.
export function computeStats(equipped: Equipped, allocated: Attrs = {}, weapon?: number): Aggregate {
  const sum = Object.fromEntries(Object.keys(STAT_KEYS).map((k) => [k, 0])) as Record<StatKey, number>
  const sources: Partial<Record<StatKey, StatSource[]>> = {}
  const hooks = new Set<HookId>()
  const cond: CondMod[] = []
  const procs: ProcSource[] = []
  const words: GlyphWord[] = []
  const worn: Record<string, Set<string>> = {}
  const add = (m: StatMod, label: string) => {
    if (!m.value) return
    ;(sources[m.stat] ??= []).push({ label, value: m.value, ...(m.when ? { when: m.when } : {}) })
    if (m.when) cond.push(m as CondMod)
    else sum[m.stat] += m.value
  }
  for (const slot of SLOTS) {
    const item = equipped[slot]
    if (!item || !BASE_BY_ID[item.baseId]) continue
    for (const m of itemMods(item, slot)) add(m, m.label)
    const uniq = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined
    if (uniq) {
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
    const n = worn[set.id]?.size ?? 0
    if (n >= 2) for (const m of set.twoPiece) add(m, `${set.name} (2)`)
    if (n >= 3) for (const m of set.threePiece) add(m, `${set.name} (3)`) // cumulative with twoPiece (data.ts)
    if (n >= 5) for (const m of set.fivePiece ?? []) add(m, `${set.name} (5)`)
    if (n >= set.allowedBases.length) (set.capstone ?? []).forEach((proc, i) => procs.push({ key: `set:${set.id}:${i}`, name: set.name, proc }))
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
  sum.armor = Math.round(sum.armor * (1 + sum.armorInc / 100))
  const raw = Object.freeze({ ...sum })
  for (const k of Object.keys(CAPS) as StatKey[]) sum[k] = Math.min(sum[k], CAPS[k] as number)
  return { stats: Object.freeze(sum), hooks, raw, cond, procs, words, attrs, sources }
}

// Stats right now: the totals plus every conditional modifier whose condition is in `flags`, plus timed buffs, then caps.
// armorInc from a condition or buff is applied to the armour total again here.
export function resolveStats(agg: Aggregate, flags: ReadonlySet<CondId>, buffs: readonly StatMod[] = []): Stats {
  const live = agg.cond.filter((m) => flags.has(m.when))
  if (!live.length && !buffs.length) return agg.stats
  const sum = { ...agg.raw } as Record<StatKey, number>
  const baseArmor = sum.armorInc > -100 ? sum.armor / (1 + sum.armorInc / 100) : sum.armor
  let flatArmor = 0
  for (const m of [...live, ...buffs]) {
    if (m.stat === 'armor') flatArmor += m.value
    else sum[m.stat] += m.value
  }
  sum.armor = Math.round((baseArmor + flatArmor) * (1 + sum.armorInc / 100))
  for (const k of Object.keys(CAPS) as StatKey[]) sum[k] = Math.min(sum[k], CAPS[k] as number)
  return sum
}

// Memo keyed on the journey object. A hit needs the same equipped-map object AND the same gearVersion AND weapon school.
// Mutators replace the equipped map (never edit an item in place) and bump gearVersion (attribute allocation included).
type Memoable = { equipped: Equipped; level: number; gearVersion: number; attrs?: Attrs; weapon?: number }
const memo = new WeakMap<object, { equipped: Equipped; gearVersion: number; weapon: number | undefined; result: Aggregate }>()

export function aggregateStats(j: Memoable): Aggregate {
  const hit = memo.get(j)
  if (hit && hit.equipped === j.equipped && hit.gearVersion === j.gearVersion && hit.weapon === j.weapon) return hit.result
  const result = computeStats(j.equipped, j.attrs, j.weapon)
  memo.set(j, { equipped: j.equipped, gearVersion: j.gearVersion, weapon: j.weapon, result })
  return result
}

// Ring bases fit ring1 or ring2: take the first empty ring, else ring1.
export function targetSlot(equipped: Equipped, item: ItemInstance): Slot {
  const base = BASE_BY_ID[item.baseId]
  if (base.slot !== 'ring1') return base.slot
  return !equipped.ring1 ? 'ring1' : !equipped.ring2 ? 'ring2' : 'ring1'
}

// Port of B stats.ts:215 compareItemWithEquipped: stat deltas if `item` replaced what `slot` holds (default: the slot it would take,
// pass ring2 to compare against the second ring). Never reads .affixes in combat. Conditional modifiers are not in the deltas.
export function compareItemWithEquipped(
  j: { equipped: Equipped; attrs?: Attrs; weapon?: number },
  item: ItemInstance,
  slot: Slot = targetSlot(j.equipped, item),
): Array<{ stat: StatKey; delta: number }> {
  const before = computeStats(j.equipped, j.attrs, j.weapon).stats
  const after = computeStats({ ...j.equipped, [slot]: item }, j.attrs, j.weapon).stats
  return (Object.keys(STAT_KEYS) as StatKey[])
    .map((stat) => ({ stat, delta: round2(after[stat] - before[stat]) }))
    .filter((d) => d.delta !== 0)
}

// Headline numbers of the character screen. power = the weapon school's catalog power.
export function headline(stats: Stats, power: number, maxLife: number): { attack: number; armor: number; life: number } {
  const crit = 1 + (Math.min(stats.critChance, CAPS.critChance as number) / 100) * ((50 + stats.critDamage) / 100)
  return {
    attack: Math.round(power * (1 + stats.dmgInc / 100) * crit * (1 + stats.attackSpeed / 100) * 10),
    armor: Math.round(stats.armor),
    life: Math.round(maxLife),
  }
}
// One number to rank an item by in the grid (D4 "item power"): item level, rarity, masterwork.
export function itemPower(item: ItemInstance): number {
  const r = { normal: 0, magic: 10, rare: 25, legendary: 40, set: 45, unique: 50, ancestral: 60 }[item.rarity] ?? 0
  return item.ilvl * 10 + r + (item.mw?.rank ?? 0) * 5
}
