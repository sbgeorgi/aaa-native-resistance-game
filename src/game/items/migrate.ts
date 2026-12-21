// v3 -> v4 save migration and gear sanitising (SPEC2 §8.3, §8.4, C1, H8). Pure: returns new objects, never mutates its input.
// Nothing is dropped: an item or stock entry that cannot be kept is copied, raw, into quarantinedItems (C1).
import { items, WEAPON_BASE_BY_INDEX } from '../catalog'
import { AFFIX_FAMILY_BY_ID, ASPECT_BY_ID, BASE_BY_ID, GEM_BY_ID, MANUAL_BY_ID, UNIQUE_BY_ID, SET_BY_ID, baseFitsSlot } from './data'
import { GEAR_VAULT_MAX } from './forge'
import { EXTRA_FIELDS, OVERFLOW_MULT, extraProblem, validateItem, valueRange } from './generate'
import { MISSION_TABLE, xpToNext } from '../progression'
import { attrPointsTotal } from './stats'
import { ATTR_KEYS, SLOTS, type AffixRoll, type AttrKey, type ItemInstance, type Slot } from './types'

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
// A branded Overflow item may pass its tier maximum by OVERFLOW_MULT (the only way a value leaves its range).
function affixRange(a: AffixRoll, item?: ItemInstance): readonly [number, number] | null {
  const fam = AFFIX_FAMILY_BY_ID[a.family]
  const r = fam ? valueRange(fam, a.tier) : null
  return r && item?.brand?.o === 'overflow' ? [r[0], r[1] * OVERFLOW_MULT] : r
}

// ---- 0.19 journey fields: attrs, gearVault, codex, manuals. A 0.18 save has none; the clean* helpers give the safe default. ----
export const zeroAttrs = (): Record<AttrKey, number> => ({ might: 0, grace: 0, lore: 0, resolve: 0 })
export const attrsOk = (a: unknown, level: unknown): boolean =>
  isObj(a) && Object.keys(a).length === ATTR_KEYS.length &&
  ATTR_KEYS.every((k) => Number.isSafeInteger(a[k]) && (a[k] as number) >= 0) &&
  ATTR_KEYS.reduce((n, k) => n + (a[k] as number), 0) <= attrPointsTotal(Number(level) || 0)
export const codexOk = (c: unknown): boolean =>
  isObj(c) && Object.entries(c).every(([id, n]) => !!ASPECT_BY_ID[id] && typeof n === 'number' && n >= 0 && n <= 1)
export const manualsOk = (m: unknown): boolean =>
  Array.isArray(m) && new Set(m).size === m.length && m.every((id) => typeof id === 'string' && !!MANUAL_BY_ID[id])
export const gearVaultOk = (v: unknown): boolean => Array.isArray(v) && v.length <= GEAR_VAULT_MAX && v.every((it) => itemOk(it))

function cleanAttrs(raw: unknown, level: unknown): Record<AttrKey, number> {
  const a = zeroAttrs()
  if (isObj(raw)) for (const k of ATTR_KEYS) if (Number.isSafeInteger(raw[k]) && (raw[k] as number) > 0) a[k] = raw[k] as number
  return attrsOk(a, level) ? a : zeroAttrs() // over-allocated: all four reset
}
function cleanCodex(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (isObj(raw)) for (const [id, n] of Object.entries(raw)) if (ASPECT_BY_ID[id] && typeof n === 'number' && Number.isFinite(n)) out[id] = Math.min(1, Math.max(0, n))
  return out
}
const cleanManuals = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && !!MANUAL_BY_ID[id]))] : []

// ---- 0.24 journey fields (spec 10.2) ----
export const FIRST_RUN_FLAGS = ['fr_drop1', 'fr_drop2', 'fr_drops3', 'fr_elite', 'fr_orb'] as const
export const CACHE_MAX = 300 // waiting War Cache cards, far past what a save collects
// Pure; upgrade() applies it once, when armoryRev is absent. A save past level 1 skips the first-run script and is owed one
// weapon of its school at the next boss (mig_weapon): foes grew with weapon scaling and its weapon may be old.
export function migrateArmory2(j: Obj): Obj {
  return {
    currents: [], seats: {}, // an absent seat is variation 0 with nothing owned
    firstRun: Number(j.level) > 1 ? [...FIRST_RUN_FLAGS, 'mig_weapon'] : [],
    cache: [], vendor: { restocks: 0, caches: 0, taken: [] }, armoryRev: 2,
  }
}
const count = (n: unknown, max: number): boolean => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max
const distinct = (v: unknown, ok: (e: unknown) => boolean): boolean => Array.isArray(v) && new Set(v).size === v.length && v.every(ok)
const nodeOk = (n: unknown): boolean => count(n, 63) && (n as number) >= 17 // skills.ts BOARD path nodes; 0-16 are the sunstone Tide Path
const flagOk = (f: unknown): boolean => f === 'mig_weapon' || (FIRST_RUN_FLAGS as readonly unknown[]).includes(f)
const seatOk = (s: unknown): boolean =>
  isObj(s) && count(s.v, 2) && distinct(s.own, (e) => e === 1 || e === 2) &&
  Array.isArray(s.sup) && s.sup.length === 2 && s.sup.every((g) => g === null || (typeof g === 'string' && Object.hasOwn(GEM_BY_ID, g)))
const seatsOk = (s: unknown): boolean => isObj(s) && Object.keys(s).length <= 8 && Object.values(s).every(seatOk)
const vendorOk = (v: unknown): boolean =>
  isObj(v) && count(v.restocks, 1000) && count(v.caches, 1000) && distinct(v.taken, (e) => count(e, 5)) && (v.seed === undefined || count(v.seed, 0xffffffff))
export const armory2Ok = (j: Obj): boolean =>
  j.armoryRev === 2 && distinct(j.currents, nodeOk) && seatsOk(j.seats) && distinct(j.firstRun, flagOk) && vendorOk(j.vendor) &&
  Array.isArray(j.cache) && j.cache.length <= CACHE_MAX && j.cache.every((it) => itemOk(it))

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
  if (!it.affixes.every((a) => { const r = affixRange(a, it); return !!r && a.value >= r[0] - 0.01 && a.value <= r[1] + 0.01 })) return false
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
    const r = Number.isFinite(a.value) ? affixRange(a, fixed) : null
    if (!r) {
      touched = true
      continue
    }
    const value = Math.round(Math.min(Math.max(a.value, r[0]), r[1]) * 100) / 100
    if (value !== a.value) touched = true
    kept.push({ ...a, value })
  }
  fixed = { ...fixed, affixes: kept }
  // A bad 0.19 optional field is dropped and the item stays; a legendary left without its aspect is a rare (like an unknown unique)
  if (BASE_BY_ID[fixed.baseId]) {
    for (const f of EXTRA_FIELDS) {
      if (!extraProblem(fixed, f)) continue
      const { [f]: _gone, ...rest } = fixed
      fixed = rest as ItemInstance
      touched = true
    }
    if (fixed.rarity === 'legendary' && !fixed.aspect) {
      fixed = { ...fixed, rarity: 'rare' }
      touched = true
    }
  }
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
  const gearVault: ItemInstance[] = []
  for (const raw of Array.isArray(j.gearVault) ? j.gearVault : []) {
    const it = repairItem(raw, q, 'gearVault')
    if (!it) continue
    if (gearVault.length < GEAR_VAULT_MAX) gearVault.push(it)
    else q.push({ reason: 'gearVault: over the slot cap', raw })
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
  const cache: ItemInstance[] = []
  for (const raw of Array.isArray(j.cache) ? j.cache : []) {
    const it = repairItem(raw, q, 'cache')
    if (!it) continue
    if (cache.length < CACHE_MAX) cache.push(it)
    else q.push({ reason: 'cache: over the slot cap', raw })
  }
  // A bad 0.24 field goes back to its default; the rest of the save is untouched
  const list = (v: unknown, ok: (e: unknown) => boolean) => (Array.isArray(v) ? [...new Set(v.filter(ok))] : [])
  return {
    ...j,
    equipped,
    stash,
    cache,
    currents: list(j.currents, nodeOk),
    seats: isObj(j.seats) ? Object.fromEntries(Object.entries(j.seats).filter(([, s]) => seatOk(s)).slice(0, 8)) : {},
    firstRun: list(j.firstRun, flagOk),
    vendor: vendorOk(j.vendor) ? j.vendor : { restocks: 0, caches: 0, taken: [] },
    armoryRev: 2,
    attrs: cleanAttrs(j.attrs, j.level),
    gearVault,
    codex: cleanCodex(j.codex),
    manuals: cleanManuals(j.manuals),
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
