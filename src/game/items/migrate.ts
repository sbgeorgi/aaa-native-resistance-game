// v3 -> v4 save migration and gear sanitising (SPEC2 §8.3, §8.4, C1, H8). Pure: returns new objects, never mutates its input.
// Nothing is dropped: an item or stock entry that cannot be kept is copied, raw, into quarantinedItems (C1).
import { items, WEAPON_BASE_BY_INDEX } from '../catalog'
import { AFFIX_FAMILY_BY_ID, AFFIX_TIER_RANGES, BASE_BY_ID, GREATER_DMG_RANGE, UNIQUE_BY_ID, SET_BY_ID, baseFitsSlot } from './data'
import { validateItem } from './generate'
import { MISSION_TABLE, xpToNext } from '../progression'
import { SLOTS, type AffixRoll, type ItemInstance, type Slot } from './types'

export { WEAPON_BASE_BY_INDEX }
export const STASH_MAX = 60

export type Quarantined = { reason: string; raw: unknown }
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

// The weapon-slot item for a school index (SPEC2 §8.3). Callers check the index first.
export function starterWeapon(school: number, uid: string): ItemInstance {
  return { uid, baseId: WEAPON_BASE_BY_INDEX[school], ilvl: 1, rarity: 'normal', affixes: [] }
}

// journey.weapon is the school selector used by combat. The equipped weapon is the source of truth when there is one (H8).
export function syncWeapon(j: { equipped: Partial<Record<Slot, ItemInstance>>; weapon: number }) {
  const w = j.equipped.weapon
  const school = w ? BASE_BY_ID[w.baseId]?.weaponSchool : undefined
  if (typeof school === 'number') j.weapon = school
}

// An affix value's legal range: its tier range times the family scale (§6.3). Null for an unknown family or tier.
function affixRange(a: AffixRoll): readonly [number, number] | null {
  const fam = AFFIX_FAMILY_BY_ID[a.family]
  if (!fam || !Number.isInteger(a.tier) || a.tier < 1 || a.tier > 8) return null
  const [lo, hi] = a.tier === 8 ? GREATER_DMG_RANGE : AFFIX_TIER_RANGES[fam.kind][a.tier - 1]
  return [lo * fam.scale, hi * fam.scale]
}

// Strict item check used by validJourney: shape, the §6.1 rarity rules (validateItem), affix values in range, and the slot.
export function itemOk(raw: unknown, slot?: string): raw is ItemInstance {
  if (!isObj(raw) || typeof raw.uid !== 'string' || !raw.uid || raw.uid.length > 64 || !Array.isArray(raw.affixes)) return false
  if (!raw.affixes.every(isObj)) return false
  const it = raw as unknown as ItemInstance
  try {
    if (!validateItem(it).ok) return false
  } catch {
    return false
  }
  // 0.01: values are stored rounded to 2 decimals
  if (!it.affixes.every((a) => { const r = affixRange(a); return !!r && a.value >= r[0] - 0.01 && a.value <= r[1] + 0.01 })) return false
  return slot === undefined || ((SLOTS as readonly string[]).includes(slot) && baseFitsSlot(BASE_BY_ID[it.baseId], slot as Slot))
}

// Keeps a repaired item in play and quarantines its raw copy. Returns null when the item cannot be kept.
function repairItem(raw: unknown, q: Quarantined[], where: string): ItemInstance | null {
  if (!isObj(raw)) {
    q.push({ reason: `${where}: not an item`, raw })
    return null
  }
  let fixed = { ...raw, affixes: Array.isArray(raw.affixes) ? raw.affixes.filter(isObj) : [] } as unknown as ItemInstance
  let touched = false
  // A unique or set this build no longer knows becomes a magic item with the same affixes (SPEC2 §8.4 step 3)
  if (fixed.uniqueId !== undefined && !UNIQUE_BY_ID[fixed.uniqueId]) {
    const { uniqueId: _gone, ...rest } = fixed
    fixed = { ...rest, rarity: 'magic' } as ItemInstance
    touched = true
  }
  if (fixed.setId !== undefined && !SET_BY_ID[fixed.setId]) {
    const { setId: _gone, ...rest } = fixed
    fixed = { ...rest, rarity: 'magic' } as ItemInstance
    touched = true
  }
  const kept = []
  for (const a of fixed.affixes) {
    const r = Number.isFinite(a.value) ? affixRange(a) : null
    if (!r) {
      touched = true
      continue
    }
    const value = Math.round(Math.min(Math.max(a.value, r[0]), r[1]) * 100) / 100
    if (value !== a.value) touched = true
    kept.push({ ...a, value })
  }
  fixed = { ...fixed, affixes: kept }
  if (!itemOk(fixed)) {
    q.push({ reason: `${where}: failed item validation`, raw })
    return null
  }
  if (touched) q.push({ reason: `${where}: repaired, kept in play`, raw })
  return fixed
}

// Never rejects and never drops: whatever cannot be kept goes to quarantinedItems with its raw JSON (C1).
export function sanitizeGear(j: Obj): Obj {
  const q: Quarantined[] = Array.isArray(j.quarantinedItems) ? [...(j.quarantinedItems as Quarantined[])] : []
  const equipped: Partial<Record<Slot, ItemInstance>> = {}
  if (isObj(j.equipped)) {
    for (const [slot, raw] of Object.entries(j.equipped)) {
      const it = repairItem(raw, q, `equipped.${slot}`)
      if (!it) continue
      if (!itemOk(it, slot)) {
        q.push({ reason: `equipped.${slot}: item does not fit the slot`, raw })
        continue
      }
      equipped[slot as Slot] = it
    }
  }
  const stash: ItemInstance[] = []
  for (const raw of Array.isArray(j.stash) ? j.stash : []) {
    const it = repairItem(raw, q, 'stash')
    if (!it) continue
    if (stash.length < STASH_MAX) stash.push(it)
    else q.push({ reason: 'stash: over the slot cap', raw })
  }
  // Unknown stock ids would fail validJourney's strict inventory rule (storage.cjs:43); they are quarantined, not dropped
  const stock = (bag: unknown, name: string): unknown => {
    if (!isObj(bag)) return bag
    const out: Obj = {}
    for (const [id, n] of Object.entries(bag)) {
      if (Object.hasOwn(items, id) && Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 9999) out[id] = n
      else q.push({ reason: `${name}: unknown or invalid stock ${id}`, raw: { id, n } })
    }
    return out
  }
  return {
    ...j,
    equipped,
    stash,
    inventory: stock(j.inventory, 'inventory'),
    hold: stock(j.hold, 'hold'),
    vault: stock(j.vault, 'vault'),
    quarantinedItems: q,
  }
}

// v3 -> v4 (SPEC2 §8.4). Every v3 field is copied unchanged. Gear comes from the weapon school. Call sanitizeGear after it.
export function migrate(v3: Obj, tideUnlocked = false): Obj {
  const school = v3.weapon
  const weapon = Number.isInteger(school) && WEAPON_BASE_BY_INDEX[school as number] ? starterWeapon(school as number, 'legacy-w') : undefined
  // #15: 0.17 foes at a mission expect the 0.17 level there, so a slower 0.16 save is raised to it (xp 0). #14: 0.16 capped the level
  // at 30 but kept banking xp; with the cap at 60 that bank would cash in several levels at once, so xp stays below the next level.
  const row = MISSION_TABLE[Math.min(Math.max(Number(v3.mission) || 0, 0), MISSION_TABLE.length - 1)]
  const raise = Number.isInteger(v3.level) && (v3.level as number) < row.lv
  const level = raise ? row.lv : v3.level
  const xp = raise ? 0 : Number.isInteger(level) && typeof v3.xp === 'number' ? Math.min(v3.xp, xpToNext(level as number) - 1) : v3.xp
  return {
    ...v3,
    level,
    xp,
    schemaVersion: 4,
    equipped: weapon ? { weapon } : {},
    stash: [],
    pity: { elite: 0 },
    tide: { unlocked: tideUnlocked, tier: 0, depth: 0 },
    gearVersion: 0,
    quarantinedItems: [],
  }
}
