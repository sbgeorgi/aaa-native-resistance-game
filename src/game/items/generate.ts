// Item generation (SPEC2 §6.1-6.3, §6.5, §6.8). Pure: every random draw comes from the injected rng.
// rollItem applies the per-kill drop roll (DROP_CHANCE) and returns null on a miss. Count targets (rare 4-6 etc.) are
// generation targets, clamped to what the slot can hold (affixCapacity). validateItem enforces the upper count bounds
// (§6.1 maximums) and no lower bound, so a crafted item never fails on reload for having too few affixes.
import {
  ANCESTRAL_MIN_ILVL, DROP_CHANCE, ILVL_CAP, LEGENDARY_CHANCE, LEGENDARY_MIN_ILVL, LEVEL_CAP, PITY, SOCKET_CHANCE, dropChance, pityGroup,
  rarityWeights, type Band,
} from '../progression'
import {
  AFFIX_FAMILIES, AFFIX_FAMILY_BY_ID, AFFIX_TIER_GATES, ASPECTS, ASPECT_BY_ID, aspectSlots, BOSS_LEDGER, BASES, BASE_BY_ID, EMBER_LINE_BY_ID,
  GEM_BY_ID, GREATER_CHANCE, GREATER_TIER_GATE, INVOCATION_BY_ID, MANUAL_BY_ID, RITE_BY_ID, SET_BY_ID,
  SETS, SOCKET_MAX, TEMPER_CHARGES, TEMPER_MAX, UNIQUE_BY_ID, UNIQUES, baseFitsSlot, valueRange,
} from './data'
import { MW_MAX_RANK } from './stats'
import {
  RARITIES_ORDER, SLOTS, type AffixFamilyDef, type AffixGroup, type AffixRoll, type AffixSide, type BaseDef, type ItemInstance,
  type PityState, type Rarity, type Slot,
} from './types'

export { valueRange }
export type Kind = 'foot' | 'elite' | 'boss'
// 0.24 opts: band picks the rarity row (absent = the 0.23 table); school is the wearer's weapon school (only its dmgInc_schoolN line may
// roll); pity and seen drive the legendary pity and the unseen-unique preference; al + level pick the drop chance (absent = DROP_CHANCE).
export interface RollOpts {
  ilvl: number; slot: Slot; kind: Kind; magicFind: number; rng: () => number; forceRarity?: Rarity | 'mythic'
  band?: Band; school?: number; pity?: PityState; seen?: readonly string[]; al?: number; level?: number
  boss?: string // a Tide trial boss: its ledger (BOSS_LEDGER) weighs the chase ids
  sure?: boolean // no drop roll: War Cache, vendor and scripted drops
}
// What rollRarity can answer: a Mythic is a unique def with mythic: true, so it is never a stored rarity
export type RolledRarity = Rarity | 'mythic'
type Choice = { base: BaseDef; uniqueId?: string; setId?: string }
// How many of a group one generated item may hold (a validator never enforces this, so an old item with three loads)
const groupLimit = (g: AffixGroup, ilvl: number) => (g === 'attr' ? 2 : g === 'tenet' ? (ilvl < 12 ? 1 : 2) : 1)
// A Sovereign: 4% of ancestral drops roll every affix in the top 15% of its range (isSovereign in stats.ts reads it back)
export const SOVEREIGN_CHANCE = 0.04
export const SOVEREIGN_MIN_QUALITY = 0.85

const SIDE_MAX = 3
const MYTHIC_GREATER_CHANCE = 0.25 // a Mythic's rolled affixes are tier 8 this often (spec 7.2)
// Rarities that may roll Greater (tier 8) affixes, at ilvl >= GREATER_TIER_GATE
const GREATER_RARITIES: readonly Rarity[] = ['rare', 'legendary', 'unique', 'set', 'ancestral']
// Slots whose family set can hold dmgInc (the Greater affix) and 5 affixes (§6.8). Ancestral is rolled only here.
export const ANCESTRAL_SLOTS: readonly Slot[] = ['gloves', 'amulet', 'ring1', 'ring2']
// Generation targets per rarity: [min, max]. Clamped by affixCapacity(slot).
const TARGET: Record<Rarity, readonly [number, number]> = {
  normal: [0, 0], magic: [1, 2], rare: [4, 6], legendary: [4, 6], unique: [0, 2], set: [0, 2], ancestral: [5, 6],
}

const clampIlvl = (x: number) => Math.max(1, Math.min(ILVL_CAP, Math.round(x)))
const fits = (baseId: string, slot: Slot) => baseFitsSlot(BASE_BY_ID[baseId], slot)
const pick = <T>(arr: readonly T[], rng: () => number): T => arr[Math.floor(rng() * arr.length)]

function familiesFor(slot: Slot): AffixFamilyDef[] {
  return AFFIX_FAMILIES.filter((f) => f.slots.includes(slot) && !f.retired)
}

// Most affixes a slot can hold: at most 3 per side, and only as many families as that side has on the slot.
export function affixCapacity(slot: Slot): number {
  const fams = familiesFor(slot)
  const side = (s: AffixSide) => Math.min(SIDE_MAX, fams.filter((f) => f.side === s).length)
  return side('prefix') + side('suffix')
}

export function affixBounds(rarity: Rarity, slot: Slot): [number, number] {
  const cap = affixCapacity(slot)
  const [lo, hi] = TARGET[rarity]
  return [Math.min(lo, cap), Math.min(hi, cap)]
}

function tierGate(tier: number): number {
  return tier === 8 ? GREATER_TIER_GATE : AFFIX_TIER_GATES[tier - 1]
}

// 0.24 tier window: the eligible tiers (gate <= ilvl, tiers 1-7) are ranked from the top and weigh TIER_WINDOW, every lower rank
// TIER_WINDOW_REST. At ilvl 56 the top tier is 40/105 of rolls (was 1/2 under weight 2^t); at ilvl 6, where two tiers exist, 40/68.
// firstTier is a floor on the rolled tier (a family whose first tier is above the item's top eligible tier rolls that top tier).
export const TIER_WINDOW = [40, 28, 18, 9, 5] as const
export const TIER_WINDOW_REST = 2.5
export function pickTier(ilvl: number, rng: () => number, firstTier = 1): number {
  const ranked: [number, number][] = [] // [tier, weight], top tier first
  for (let t = 7; t >= 1; t--) if (AFFIX_TIER_GATES[t - 1] <= ilvl) ranked.push([t, TIER_WINDOW[ranked.length] ?? TIER_WINDOW_REST])
  const pool = ranked.filter(([t]) => t >= firstTier)
  const rows = pool.length ? pool : ranked.slice(0, 1)
  let x = rng() * rows.reduce((s, [, w]) => s + w, 0)
  for (const [t, w] of rows) {
    x -= w
    if (x < 0) return t
  }
  return rows[rows.length - 1][0]
}

// Value = uniform in the tier range x family scale, rounded to 2 decimals. minQuality lifts the floor to that share of the range.
export function rollValue(fam: AffixFamilyDef, tier: number, rng: () => number, minQuality = 0): number {
  const [lo, hi] = valueRange(fam, tier) ?? [0, 0]
  return Math.round((lo + (minQuality + rng() * (1 - minQuality)) * (hi - lo)) * 100) / 100
}

// ---- family choice (0.24): weighted, with item level gates and group limits ----
export const familyWeight = (f: AffixFamilyDef): number => f.weight ?? (f.when ? 55 : 100)
// Families a generated item may still take: slot allowed, side below 3, not used, minIlvl reached, not retired, group limit not met, and a
// school line only for the wearer's weapon school (no school given: no school line).
export function legalFamilies(current: readonly AffixRoll[], slot: Slot, ilvl: number, school?: number): AffixFamilyDef[] {
  const used = new Set(current.map((a) => a.family))
  const side = (s: AffixSide) => current.filter((a) => a.side === s).length
  const groups: Partial<Record<AffixGroup, number>> = {}
  for (const a of current) {
    const g = AFFIX_FAMILY_BY_ID[a.family]?.group
    if (g) groups[g] = (groups[g] ?? 0) + 1
  }
  return familiesFor(slot).filter(
    (f) =>
      !used.has(f.id) &&
      side(f.side) < SIDE_MAX &&
      (f.minIlvl ?? 1) <= ilvl &&
      (!f.group || (groups[f.group] ?? 0) < groupLimit(f.group, ilvl)) &&
      (!f.when?.startsWith('school') || (school !== undefined && f.when === `school${school}`)),
  )
}
export function pickFamily(pool: readonly AffixFamilyDef[], rng: () => number): AffixFamilyDef {
  let x = rng() * pool.reduce((s, f) => s + familyWeight(f), 0)
  for (const f of pool) {
    x -= familyWeight(f)
    if (x < 0) return f
  }
  return pool[pool.length - 1]
}

// Adds affixes until the item holds targetLen. Each draw is taken without replacement from the families
// still legal (unused, side below 3), so the loop cannot spin. greaterDmg puts a tier-8 dmgInc first (ancestral). greaterAny lets
// each other affix roll Greater (tier 8) with GREATER_CHANCE when ilvl allows (rare or better items).
export function fillAffixes(
  current: readonly AffixRoll[], slot: Slot, ilvl: number, targetLen: number, rng: () => number, greaterDmg = false, greaterAny = false,
  extra: { school?: number; minQuality?: number; greaterChance?: number } = {},
): AffixRoll[] {
  const out = [...current]
  const used = new Set(out.map((a) => a.family))
  const sideCount = (s: AffixSide) => out.filter((a) => a.side === s).length
  const place = (fam: AffixFamilyDef, tier: number) => {
    out.push({ family: fam.id, side: fam.side, tier, value: rollValue(fam, tier, rng, extra.minQuality) })
    used.add(fam.id)
  }
  const dmg = familiesFor(slot).find((f) => f.id === 'dmgInc')
  if (greaterDmg && dmg && !used.has(dmg.id) && sideCount(dmg.side) < SIDE_MAX) place(dmg, 8)
  while (out.length < targetLen) {
    const pool = legalFamilies(out, slot, ilvl, extra.school)
    if (pool.length === 0) break
    const fam = pickFamily(pool, rng)
    place(fam, greaterAny && ilvl >= GREATER_TIER_GATE && rng() < (extra.greaterChance ?? GREATER_CHANCE) ? 8 : pickTier(ilvl, rng, fam.firstTier))
  }
  return out
}

// Candidate bases for a rarity in a slot at an item level. Empty means the rarity cannot drop there. Only bases whose reqLevel is at
// most the item level drop, so a drop is wearable by a player near its area level (every slot has a reqLevel 1 base).
function candidatesFor(rarity: Rarity, slot: Slot, ilvl: number, mythic = false): Choice[] {
  const ok = (id: string) => fits(id, slot) && BASE_BY_ID[id].reqLevel <= ilvl
  // a Mythic comes only from the Mythic roll and a plain unique roll never hands one out
  if (rarity === 'unique') return UNIQUES.filter((u) => !!u.mythic === mythic && (u.minIlvl ?? 1) <= ilvl && ok(u.baseId)).map((u) => ({ base: BASE_BY_ID[u.baseId], uniqueId: u.id }))
  if (rarity === 'set') return SETS.filter((s) => !s.uniquesOnly).flatMap((s) => s.allowedBases.filter(ok).map((b) => ({ base: BASE_BY_ID[b], setId: s.id })))
  if (rarity === 'ancestral' && !ANCESTRAL_SLOTS.includes(slot)) return []
  return BASES.filter((b) => ok(b.id)).map((base) => ({ base }))
}

// Bases weigh 3^tier (BaseDef.tier, default 1): the best tier in reach is the most common, lower tiers stay possible. Uniques and sets
// are picked flat, except that a trial boss's chase ids weigh x3 (spec 4.3).
// 0.26: a weapon of the school in hand weighs x4 against each other school's.
function pickChoice(rarity: Rarity, choices: readonly Choice[], rng: () => number, chase?: readonly string[], school?: number): Choice {
  const flat = rarity === 'set' || (rarity === 'unique' && !chase)
  const lean = (c: Choice) => (school !== undefined && c.base.weaponSchool === school ? 4 : 1)
  if (flat && !choices.some((c) => lean(c) > 1)) return pick(choices, rng)
  const w = choices.map((c) => lean(c) * (flat ? 1 : rarity === 'unique' ? (chase?.includes(c.uniqueId as string) ? 3 : 1) : 3 ** (c.base.tier ?? 1)))
  let x = rng() * w.reduce((s, n) => s + n, 0)
  for (let i = 0; i < choices.length; i++) {
    x -= w[i]
    if (x < 0) return choices[i]
  }
  return choices[choices.length - 1]
}

const aspectsFor = (slot: Slot) => ASPECTS.filter((a) => aspectSlots(a).includes(slot))
const socketCap = (base: BaseDef) => base.maxSockets ?? SOCKET_MAX[base.slot]

// Weighted rarity from progression.rarityWeights (§6.2). A rarity legal in no slot at this ilvl becomes rare, so the roll never returns
// null. A rarity with no base in the given slot stays (rollItem moves it to a slot that has one), so the §6.2 weights hold.
export function rollRarity(
  kind: Kind, magicFind: number, ilvl: number, slot: Slot, rng: () => number, forced?: RolledRarity, band?: Band, mythicMult = 1,
): RolledRarity {
  const hasMythic = UNIQUES.some((u) => u.mythic)
  // Ancestral needs ilvl >= ANCESTRAL_MIN_ILVL (its tier-8 roll is gated at 60) and a slot that can hold dmgInc.
  const legal = (r: RolledRarity) => {
    const m = r === 'mythic'
    const rar: Rarity = m ? 'unique' : r
    return (
      (candidatesFor(rar, slot, ilvl, m).length > 0 || SLOTS.some((s) => candidatesFor(rar, s, ilvl, m).length > 0)) &&
      (r !== 'ancestral' || ilvl >= ANCESTRAL_MIN_ILVL)
    )
  }
  if (forced) return legal(forced) ? forced : forced === 'mythic' ? 'unique' : 'rare'
  const w: Partial<Record<RolledRarity, number>> = rarityWeights(kind, magicFind, ilvl, band) // legendary has no weight: a sub-roll of rare
  w.mythic = hasMythic ? (w.mythic ?? 0) * mythicMult : 0 // without a Mythic def its weight would only steal from the other rarities
  const order: readonly RolledRarity[] = [...RARITIES_ORDER, 'mythic']
  const total = order.reduce((s, r) => s + (w[r] ?? 0), 0)
  let x = rng() * total
  let picked: RolledRarity = 'rare'
  for (const r of order) {
    if ((w[r] ?? 0) <= 0) continue
    picked = r
    if (x < (w[r] ?? 0)) break
    x -= (w[r] ?? 0)
  }
  return legal(picked) ? picked : 'rare'
}

let uidSeq = 0
function newUid(rng: () => number): string {
  uidSeq += 1
  return `${Date.now().toString(36)}${uidSeq.toString(36)}${Math.floor(rng() * 36 ** 4).toString(36)}`
}

// Port of B generator.ts:147-159 shape (ilvl clamp, rng injection). Constants are §6.2 and progression.ts, not B's.
// Per-kill drop roll (DROP_CHANCE, §6.2, §15.4): null = no drop. Callers must not roll the drop again. forceRarity does not bypass it.
export function rollItem(opts: RollOpts): ItemInstance | null {
  const { rng } = opts
  if (!opts.sure && rng() >= (opts.al === undefined ? DROP_CHANCE[opts.kind] : dropChance(opts.kind, opts.al, opts.level ?? LEVEL_CAP))) return null
  const ilvl = clampIlvl(opts.ilvl)
  const forced = opts.forceRarity
  const ledger = opts.boss === undefined ? undefined : BOSS_LEDGER[opts.boss]
  const r = rollRarity(opts.kind, opts.magicFind, ilvl, opts.slot, rng, forced === 'legendary' ? 'rare' : forced, opts.band, ledger?.mythicMult)
  const mythic = r === 'mythic'
  let rarity: Rarity = mythic ? 'unique' : r
  // Legendary is a sub-roll of a rolled rare (or forced): it needs an aspect that fits the slot. A forced rare stays rare.
  // Legendary pity: enough rare-or-better drops without one and the next rare is certain to be legendary.
  let aspect: ItemInstance['aspect']
  if (rarity === 'rare' && (forced === undefined || forced === 'legendary')) {
    const fit = aspectsFor(opts.slot)
    const sure = opts.pity !== undefined && (opts.pity.legendary ?? 0) >= PITY.legendary[pityGroup(opts.band ?? 'P')]
    const chance = sure ? 1 : Math.min(0.75, LEGENDARY_CHANCE[opts.kind] * (1 + Math.max(0, opts.magicFind) / 100))
    if (fit.length && (forced === 'legendary' || (ilvl >= LEGENDARY_MIN_ILVL && rng() < chance))) {
      rarity = 'legendary'
      aspect = { id: pick(fit, rng).id, roll: Math.round(rng() * 1000) / 1000 }
    }
  }
  // No unique fits boots and no set the weapon: such a roll moves to a slot that has a base for it instead of becoming rare
  let slot = candidatesFor(rarity, opts.slot, ilvl, mythic).length ? opts.slot : pick(SLOTS.filter((s) => candidatesFor(rarity, s, ilvl, mythic).length > 0), rng)
  // A forced unique and every Mythic prefer an id never found, in any slot: a slot whose ids are all seen moves to one that has a fresh id
  const preferFresh = rarity === 'unique' && opts.seen !== undefined && (mythic || forced === 'unique')
  const hasFresh = (s: Slot) => candidatesFor(rarity, s, ilvl, mythic).some((c) => c.uniqueId && !opts.seen?.includes(c.uniqueId))
  if (preferFresh && !hasFresh(slot)) { const open = SLOTS.filter(hasFresh); if (open.length) slot = pick(open, rng) }
  let choices = candidatesFor(rarity, slot, ilvl, mythic)
  if (choices.length === 0) return null // only reachable for a slot with no bases (unknown slot)
  // with all ids seen the pick is uniform again
  if (preferFresh) {
    const fresh = choices.filter((c) => c.uniqueId && !opts.seen?.includes(c.uniqueId))
    if (fresh.length) choices = fresh
  }
  const c = pickChoice(rarity, choices, rng, ledger?.chase, opts.school)
  const [lo, hi] = affixBounds(rarity, slot)
  const count = lo + Math.floor(rng() * (hi - lo + 1))
  const sovereign = rarity === 'ancestral' && rng() < SOVEREIGN_CHANCE
  const affixes = fillAffixes([], slot, ilvl, count, rng, rarity === 'ancestral', GREATER_RARITIES.includes(rarity), {
    school: opts.school, minQuality: sovereign ? SOVEREIGN_MIN_QUALITY : 0, greaterChance: mythic ? MYTHIC_GREATER_CHANCE : undefined,
  })
  // the trial boss may set a floor under the base quality of its weapons (spec 4.3)
  const floor = BASE_BY_ID[c.base.id].slot === 'weapon' ? (ledger?.weaponBq ?? 0) : 0
  const bq = Math.round((floor + rng() * (1 - floor)) * 1000) / 1000
  const ranged = (c.uniqueId ? (UNIQUE_BY_ID[c.uniqueId]?.mods ?? []) : []).filter((m) => m.lo !== undefined && m.hi !== undefined).length
  const uRolls = Array.from({ length: ranged }, () => Math.round(rng() * 100) / 100)
  let sockets = 0
  for (let i = 0; i < socketCap(c.base); i++) if (rng() < SOCKET_CHANCE[opts.kind]) sockets++
  return {
    uid: newUid(rng),
    baseId: c.base.id,
    ilvl,
    rarity,
    affixes,
    bq,
    ...(c.uniqueId ? { uniqueId: c.uniqueId } : {}),
    ...(ranged ? { uRolls } : {}),
    ...(c.setId ? { setId: c.setId } : {}),
    ...(sockets ? { sockets: Array<string | null>(sockets).fill(null) } : {}),
    ...(aspect ? { aspect } : {}),
  }
}

// ---- the 0.19 optional fields. extraProblem is shared with migrate.ts, which drops a bad field and keeps the item. ----
export const EXTRA_FIELDS = ['sockets', 'aspect', 'tempers', 'temperLeft', 'mw', 'junk', 'bq', 'uRolls', 'cx', 'sealed', 'brand', 'fav'] as const
export const BRAND_OUTCOMES = ['line', 'socket', 'overflow', 'scar', 'ash'] as const
// Ember Brand Overflow: every value may pass its tier maximum by this much
export const OVERFLOW_MULT = 1.1
export const CRAFT_LIMIT = { pol: 8, foc: 3, enc: 3 } as const
export type ExtraField = (typeof EXTRA_FIELDS)[number]
const RING_SLOTS: readonly Slot[] = ['ring1', 'ring2']
const slotAllowed = (list: readonly Slot[], base: BaseDef) =>
  list.includes(base.slot) || (RING_SLOTS.includes(base.slot) && RING_SLOTS.some((s) => list.includes(s)))
const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

// Why one new optional field is illegal on this item, or null when it is absent or fine. A legendary with no aspect is caught by validateItem.
export function extraProblem(item: ItemInstance, field: ExtraField): string | null {
  const base = BASE_BY_ID[item.baseId]
  const v: unknown = item[field]
  if (v === undefined) return null
  switch (field) {
    case 'junk':
      return typeof v === 'boolean' ? null : 'junk is not a boolean'
    case 'bq':
      return typeof v === 'number' && v >= 0 && v <= 1 ? null : 'bq outside 0..1'
    case 'sockets': {
      if (!Array.isArray(v) || v.length > socketCap(base) + (item.brand?.o === 'socket' ? 1 : 0)) return 'more sockets than the base holds'
      let rites = 0
      let invocations = 0
      for (const id of v) {
        if (id === null) continue
        if (typeof id !== 'string') return 'bad socket entry'
        if (RITE_BY_ID[id]) rites++
        else if (INVOCATION_BY_ID[id]) invocations++
        else if (!GEM_BY_ID[id]) return `unknown socketable ${id}`
      }
      return rites > 1 || invocations > 1 ? 'more than one rite or invocation' : null
    }
    case 'aspect': {
      if (!isRec(v)) return 'aspect is not an object'
      const a = typeof v.id === 'string' ? ASPECT_BY_ID[v.id] : undefined
      if (!a) return 'unknown aspect'
      if (typeof v.roll !== 'number' || !(v.roll >= 0 && v.roll <= 1)) return 'aspect roll outside 0..1'
      if (!slotAllowed(aspectSlots(a), base)) return `${a.id} not allowed on ${base.slot}`
      return item.rarity === 'legendary' ? null : 'aspect on a non-legendary'
    }
    case 'tempers': {
      if (!Array.isArray(v) || v.length > TEMPER_MAX) return 'too many tempers'
      const cats = new Set<string>()
      for (const t of v) {
        const m = isRec(t) && typeof t.manual === 'string' ? MANUAL_BY_ID[t.manual] : undefined
        if (!isRec(t) || !m) return 'unknown manual'
        if (!Number.isInteger(t.index) || (t.index as number) < 0 || (t.index as number) >= m.pool.length) return 'temper index outside the pool'
        if (!slotAllowed(m.slots, base)) return `${m.id} not allowed on ${base.slot}`
        if (cats.has(m.category)) return 'two tempers of one category'
        cats.add(m.category)
        if (typeof t.value !== 'number' || !Number.isFinite(t.value)) return 'non-finite temper value'
      }
      return null
    }
    case 'uRolls': {
      const ranged = (item.uniqueId ? UNIQUE_BY_ID[item.uniqueId]?.mods ?? [] : []).filter((m) => m.lo !== undefined && m.hi !== undefined).length
      return Array.isArray(v) && v.length === ranged && v.every((x) => typeof x === 'number' && x >= 0 && x <= 1) ? null : 'uRolls do not match the ranged unique mods'
    }
    case 'cx': {
      if (!isRec(v)) return 'cx is not an object'
      for (const k of ['pol', 'foc', 'enc', 'n'] as const) if (!Number.isInteger(v[k]) || (v[k] as number) < 0) return `cx.${k} is not a count`
      for (const k of ['pol', 'foc', 'enc'] as const) if ((v[k] as number) > CRAFT_LIMIT[k]) return `cx.${k} over its limit`
      return v.pend === undefined || (typeof v.pend === 'string' && item.affixes.some((a) => a.family === v.pend)) ? null : 'cx.pend is not an affix on the item'
    }
    case 'sealed':
      return typeof v === 'string' && item.affixes.some((a) => a.family === v) ? null : 'sealed is not an affix on the item'
    case 'brand': {
      if (!isRec(v) || !(BRAND_OUTCOMES as readonly unknown[]).includes(v.o)) return 'unknown brand outcome'
      if (v.o === 'line') return typeof v.line === 'string' && EMBER_LINE_BY_ID[v.line] ? null : 'unknown ember line'
      return v.line === undefined ? null : 'ember line on a brand that gave none'
    }
    case 'fav':
      return v === true ? null : 'fav is not true'
    case 'temperLeft':
      return Number.isInteger(v) && (v as number) >= 0 && (v as number) <= TEMPER_CHARGES ? null : 'temperLeft out of range'
    case 'mw': {
      if (!isRec(v) || !Number.isInteger(v.rank) || (v.rank as number) < 0 || (v.rank as number) > MW_MAX_RANK) return 'masterwork rank out of range'
      const crits = v.crits
      if (!Array.isArray(crits) || crits.length !== Math.floor((v.rank as number) / 4)) return 'masterwork crits do not match the rank'
      const n = item.affixes.length + (Array.isArray(item.tempers) ? item.tempers.length : 0)
      return crits.every((c) => Number.isInteger(c) && c >= 0 && c < n) ? null : 'masterwork crit index outside the affixes'
    }
  }
}

// Hard rules only (§6.1, §6.3). Count targets are not checked here (see the header comment).
export function validateItem(item: ItemInstance): { ok: true } | { ok: false; reason: string } {
  const bad = (reason: string) => ({ ok: false as const, reason })
  const base = BASE_BY_ID[item.baseId]
  if (!base) return bad(`unknown base ${item.baseId}`)
  if (!RARITIES_ORDER.includes(item.rarity)) return bad(`unknown rarity ${item.rarity}`)
  if (!Number.isInteger(item.ilvl) || item.ilvl < 1 || item.ilvl > ILVL_CAP) return bad('ilvl out of range')
  if (item.rarity === 'unique') {
    const u = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined
    if (!u) return bad('unique without a known uniqueId')
    if (u.baseId !== item.baseId) return bad('unique on the wrong base')
  } else if (item.uniqueId !== undefined) return bad('uniqueId on a non-unique')
  if (item.rarity === 'set') {
    const s = item.setId ? SET_BY_ID[item.setId] : undefined
    if (!s) return bad('set without a known setId')
    if (!s.allowedBases.includes(item.baseId)) return bad('set on a non-set base')
  } else if (item.setId !== undefined) return bad('setId on a non-set')
  // §6.1 maximums (type comment: normal 0, magic 1-2, rare 4-6, unique/set 0-2 rolled, ancestral 5-6). Lower bounds are not checked.
  const max = { normal: 0, magic: 2, rare: 6, legendary: 6, unique: 2, set: 2, ancestral: 6 }[item.rarity]
  if (item.affixes.length > max) return bad(`${item.rarity} holds at most ${max} affixes`)
  const seen = new Set<string>()
  let pre = 0
  let suf = 0
  for (const a of item.affixes) {
    const fam = AFFIX_FAMILY_BY_ID[a.family]
    if (!fam) return bad(`unknown family ${a.family}`)
    if (!fam.slots.includes(base.slot)) return bad(`${a.family} not allowed on ${base.slot}`)
    if (a.side !== fam.side) return bad(`${a.family} on the wrong side`)
    if (seen.has(a.family)) return bad(`duplicate family ${a.family}`)
    seen.add(a.family)
    if (a.side === 'prefix') pre++
    else suf++
    if (!Number.isInteger(a.tier) || a.tier < 1 || a.tier > 8) return bad('tier out of range')
    if (a.tier === 8 && !GREATER_RARITIES.includes(item.rarity)) return bad('tier 8 needs a rare or better item')
    if (tierGate(a.tier) > item.ilvl) return bad('tier above the item level gate')
    if (!Number.isFinite(a.value)) return bad('non-finite value')
  }
  if (pre > SIDE_MAX || suf > SIDE_MAX) return bad('more than 3 affixes on one side')
  if (item.rarity === 'ancestral' && !item.affixes.some((a) => a.tier === 8)) return bad('ancestral without a tier-8 roll')
  for (const f of EXTRA_FIELDS) {
    const why = extraProblem(item, f)
    if (why) return bad(why)
  }
  if (item.rarity === 'legendary' && !item.aspect) return bad('legendary without an aspect')
  return { ok: true }
}
