// Item generation (SPEC2 §6.1-6.3, §6.5, §6.8). Pure: every random draw comes from the injected rng.
// rollItem applies the per-kill drop roll (DROP_CHANCE) and returns null on a miss. Count targets (rare 4-6 etc.) are
// generation targets, clamped to what the slot can hold (affixCapacity). validateItem enforces the upper count bounds
// (§6.1 maximums) and no lower bound, so a crafted item never fails on reload for having too few affixes.
import { ANCESTRAL_MIN_ILVL, DROP_CHANCE, ILVL_CAP, LEGENDARY_CHANCE, LEGENDARY_MIN_ILVL, SOCKET_CHANCE, rarityWeights } from '../progression'
import {
  AFFIX_FAMILIES, AFFIX_FAMILY_BY_ID, AFFIX_TIER_GATES, AFFIX_TIER_RANGES, ASPECTS, ASPECT_BY_ID, ASPECT_SLOTS, BASES, BASE_BY_ID,
  GEM_BY_ID, GREATER_CHANCE, GREATER_DMG_RANGE, GREATER_MULT, GREATER_TIER_GATE, INVOCATION_BY_ID, MANUAL_BY_ID, RITE_BY_ID, SET_BY_ID,
  SETS, SOCKET_MAX, TEMPER_CHARGES, TEMPER_MAX, UNIQUE_BY_ID, UNIQUES, baseFitsSlot,
} from './data'
import { MW_MAX_RANK } from './stats'
import {
  RARITIES_ORDER, SLOTS, type AffixFamilyDef, type AffixRoll, type AffixSide, type BaseDef, type ItemInstance, type Rarity, type Slot,
} from './types'

export type Kind = 'foot' | 'elite' | 'boss'
export interface RollOpts {
  ilvl: number; slot: Slot; kind: Kind; magicFind: number; rng: () => number; forceRarity?: Rarity
}
type Choice = { base: BaseDef; uniqueId?: string; setId?: string }

const SIDE_MAX = 3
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
  return AFFIX_FAMILIES.filter((f) => f.slots.includes(slot))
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

// §6.3: eligible tiers are those whose gate <= ilvl (tier 1-7). Weight 2^t, so higher tiers are favoured.
function pickTier(ilvl: number, rng: () => number): number {
  const eligible: number[] = []
  for (let t = 1; t <= 7; t++) if (AFFIX_TIER_GATES[t - 1] <= ilvl) eligible.push(t)
  const total = eligible.reduce((s, t) => s + 2 ** t, 0)
  let x = rng() * total
  for (const t of eligible) {
    x -= 2 ** t
    if (x < 0) return t
  }
  return eligible[eligible.length - 1]
}

// Legal value range of a tier (value = tier range x family scale). Tier 8 (Greater): dmgInc keeps GREATER_DMG_RANGE; every other
// family is its tier-7 range x GREATER_MULT. Null for an unknown tier.
export function valueRange(fam: AffixFamilyDef, tier: number): readonly [number, number] | null {
  if (!Number.isInteger(tier) || tier < 1 || tier > 8) return null
  if (tier === 8 && fam.id === 'dmgInc') return [GREATER_DMG_RANGE[0] * fam.scale, GREATER_DMG_RANGE[1] * fam.scale]
  const [lo, hi] = AFFIX_TIER_RANGES[fam.kind][tier === 8 ? 6 : tier - 1]
  const m = tier === 8 ? GREATER_MULT : 1
  return [lo * m * fam.scale, hi * m * fam.scale]
}

// Value = uniform in the tier range x family scale, rounded to 2 decimals.
export function rollValue(fam: AffixFamilyDef, tier: number, rng: () => number): number {
  const [lo, hi] = valueRange(fam, tier) ?? [0, 0]
  return Math.round((lo + rng() * (hi - lo)) * 100) / 100
}

// Adds affixes until the item holds targetLen. Each draw is taken without replacement from the families
// still legal (unused, side below 3), so the loop cannot spin. greaterDmg puts a tier-8 dmgInc first (ancestral). greaterAny lets
// each other affix roll Greater (tier 8) with GREATER_CHANCE when ilvl allows (rare or better items).
export function fillAffixes(
  current: readonly AffixRoll[], slot: Slot, ilvl: number, targetLen: number, rng: () => number, greaterDmg = false, greaterAny = false,
): AffixRoll[] {
  const out = [...current]
  const fams = familiesFor(slot)
  const used = new Set(out.map((a) => a.family))
  const sideCount = (s: AffixSide) => out.filter((a) => a.side === s).length
  const place = (fam: AffixFamilyDef, tier: number) => {
    out.push({ family: fam.id, side: fam.side, tier, value: rollValue(fam, tier, rng) })
    used.add(fam.id)
  }
  const dmg = fams.find((f) => f.id === 'dmgInc')
  if (greaterDmg && dmg && !used.has(dmg.id) && sideCount(dmg.side) < SIDE_MAX) place(dmg, 8)
  while (out.length < targetLen) {
    const pool = fams.filter((f) => !used.has(f.id) && sideCount(f.side) < SIDE_MAX)
    if (pool.length === 0) break
    const fam = pick(pool, rng)
    place(fam, greaterAny && ilvl >= GREATER_TIER_GATE && rng() < GREATER_CHANCE ? 8 : pickTier(ilvl, rng))
  }
  return out
}

// Candidate bases for a rarity in a slot at an item level. Empty means the rarity cannot drop there. Only bases whose reqLevel is at
// most the item level drop, so a drop is wearable by a player near its area level (every slot has a reqLevel 1 base).
function candidatesFor(rarity: Rarity, slot: Slot, ilvl: number): Choice[] {
  const ok = (id: string) => fits(id, slot) && BASE_BY_ID[id].reqLevel <= ilvl
  if (rarity === 'unique') return UNIQUES.filter((u) => ok(u.baseId)).map((u) => ({ base: BASE_BY_ID[u.baseId], uniqueId: u.id }))
  if (rarity === 'set') return SETS.flatMap((s) => s.allowedBases.filter(ok).map((b) => ({ base: BASE_BY_ID[b], setId: s.id })))
  if (rarity === 'ancestral' && !ANCESTRAL_SLOTS.includes(slot)) return []
  return BASES.filter((b) => ok(b.id)).map((base) => ({ base }))
}

// Bases weigh 3^tier (BaseDef.tier, default 1): the best tier in reach is the most common, lower tiers stay possible. Uniques and sets
// are picked flat.
function pickChoice(rarity: Rarity, choices: readonly Choice[], rng: () => number): Choice {
  if (rarity === 'unique' || rarity === 'set') return pick(choices, rng)
  const w = choices.map((c) => 3 ** (c.base.tier ?? 1))
  let x = rng() * w.reduce((s, n) => s + n, 0)
  for (let i = 0; i < choices.length; i++) {
    x -= w[i]
    if (x < 0) return choices[i]
  }
  return choices[choices.length - 1]
}

const aspectsFor = (slot: Slot) => ASPECTS.filter((a) => ASPECT_SLOTS[a.category].includes(slot))
const socketCap = (base: BaseDef) => base.maxSockets ?? SOCKET_MAX[base.slot]

// Weighted rarity from progression.rarityWeights (§6.2). A rarity legal in no slot at this ilvl becomes rare, so the roll never returns
// null. A rarity with no base in the given slot stays (rollItem moves it to a slot that has one), so the §6.2 weights hold.
export function rollRarity(kind: Kind, magicFind: number, ilvl: number, slot: Slot, rng: () => number, forced?: Rarity): Rarity {
  // Ancestral needs ilvl >= ANCESTRAL_MIN_ILVL (its tier-8 roll is gated at 60) and a slot that can hold dmgInc.
  const legal = (r: Rarity) =>
    (candidatesFor(r, slot, ilvl).length > 0 || SLOTS.some((s) => candidatesFor(r, s, ilvl).length > 0)) &&
    (r !== 'ancestral' || ilvl >= ANCESTRAL_MIN_ILVL)
  if (forced) return legal(forced) ? forced : 'rare'
  const w: Partial<Record<Rarity, number>> = rarityWeights(kind, magicFind, ilvl) // legendary has no weight: a sub-roll of rare
  const total = RARITIES_ORDER.reduce((s, r) => s + (w[r] ?? 0), 0)
  let x = rng() * total
  let picked: Rarity = 'rare'
  for (const r of RARITIES_ORDER) {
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
  if (rng() >= DROP_CHANCE[opts.kind]) return null
  const ilvl = clampIlvl(opts.ilvl)
  const forced = opts.forceRarity
  let rarity = rollRarity(opts.kind, opts.magicFind, ilvl, opts.slot, rng, forced === 'legendary' ? 'rare' : forced)
  // Legendary is a sub-roll of a rolled rare (or forced): it needs an aspect that fits the slot. A forced rare stays rare.
  let aspect: ItemInstance['aspect']
  if (rarity === 'rare' && (forced === undefined || forced === 'legendary')) {
    const fit = aspectsFor(opts.slot)
    const chance = Math.min(0.75, LEGENDARY_CHANCE[opts.kind] * (1 + Math.max(0, opts.magicFind) / 100))
    if (fit.length && (forced === 'legendary' || (ilvl >= LEGENDARY_MIN_ILVL && rng() < chance))) {
      rarity = 'legendary'
      aspect = { id: pick(fit, rng).id, roll: Math.round(rng() * 1000) / 1000 }
    }
  }
  // No unique fits boots and no set the weapon: such a roll moves to a slot that has a base for it instead of becoming rare
  const slot = candidatesFor(rarity, opts.slot, ilvl).length ? opts.slot : pick(SLOTS.filter((s) => candidatesFor(rarity, s, ilvl).length > 0), rng)
  const choices = candidatesFor(rarity, slot, ilvl)
  if (choices.length === 0) return null // only reachable for a slot with no bases (unknown slot)
  const c = pickChoice(rarity, choices, rng)
  const [lo, hi] = affixBounds(rarity, slot)
  const count = lo + Math.floor(rng() * (hi - lo + 1))
  const affixes = fillAffixes([], slot, ilvl, count, rng, rarity === 'ancestral', GREATER_RARITIES.includes(rarity))
  let sockets = 0
  for (let i = 0; i < socketCap(c.base); i++) if (rng() < SOCKET_CHANCE[opts.kind]) sockets++
  return {
    uid: newUid(rng),
    baseId: c.base.id,
    ilvl,
    rarity,
    affixes,
    ...(c.uniqueId ? { uniqueId: c.uniqueId } : {}),
    ...(c.setId ? { setId: c.setId } : {}),
    ...(sockets ? { sockets: Array<string | null>(sockets).fill(null) } : {}),
    ...(aspect ? { aspect } : {}),
  }
}

// ---- the 0.19 optional fields. extraProblem is shared with migrate.ts, which drops a bad field and keeps the item. ----
export const EXTRA_FIELDS = ['sockets', 'aspect', 'tempers', 'temperLeft', 'mw', 'junk'] as const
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
    case 'sockets': {
      if (!Array.isArray(v) || v.length > socketCap(base)) return 'more sockets than the base holds'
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
      if (!slotAllowed(ASPECT_SLOTS[a.category], base)) return `${a.id} not allowed on ${base.slot}`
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
