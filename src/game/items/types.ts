// Item model types and stat keys (SPEC2 §6.1, §15.2, §15.4). Pure: no runtime imports.

// Every item stat. Each key has a named consumer in SPEC2 §4 (checked by tools/progression-check.cjs).
// lifeRegen: kept by lead resolution M1; it has no affix family or base yet (open item, see report).
export const STAT_KEYS = {
  dmgInc: 'dmgInc',
  critChance: 'critChance',
  critDamage: 'critDamage',
  attackSpeed: 'attackSpeed',
  parryWindow: 'parryWindow',
  riposteDmg: 'riposteDmg',
  blockMit: 'blockMit',
  dmgRed: 'dmgRed',
  lifeInc: 'lifeInc',
  spirit: 'spirit',
  stamina: 'stamina',
  moveSpeed: 'moveSpeed',
  staminaRegen: 'staminaRegen',
  staminaCostRed: 'staminaCostRed',
  spiritCostRed: 'spiritCostRed',
  lifeOnHit: 'lifeOnHit',
  lifeRegen: 'lifeRegen',
  goldFind: 'goldFind',
  magicFind: 'magicFind',
  xpGain: 'xpGain',
  stormGain: 'stormGain',
} as const
export type StatKey = keyof typeof STAT_KEYS

export interface StatMod { stat: StatKey; value: number }

export const SLOTS = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'boots', 'amulet', 'ring1', 'ring2'] as const
export type Slot = (typeof SLOTS)[number]

export const RARITIES_ORDER = ['normal', 'magic', 'rare', 'unique', 'set', 'ancestral'] as const
export type Rarity = (typeof RARITIES_ORDER)[number]

export type BaseId = string        // e.g. 'w_macana', 'h_cap' (data.ts BASES)
export type AffixFamilyId = string // e.g. 'dmgInc', 'spirit' (data.ts AFFIX_FAMILIES)

export interface Implicit { stat: StatKey; value: number } // fixed, not rolled

export interface BaseDef {
  id: BaseId
  slot: Slot                       // ring bases carry 'ring1'; baseFitsSlot (data.ts) accepts ring2 too
  name: string
  reqLevel: number                 // equip gate: journey level >= reqLevel
  implicit?: { kind: 'weaponPower'; weaponIndex: number } | { kind: 'stat'; stat: StatKey; value: number }
  weaponSchool?: number            // index into catalog weapons (weapon slot only)
  icon: string                     // lucide-react icon name
}

export type AffixSide = 'prefix' | 'suffix'
export type AffixKind = 'pct' | 'flatSpirit' | 'flatStamina' | 'flatKill'

export interface AffixFamilyDef {
  id: AffixFamilyId
  side: AffixSide
  kind: AffixKind
  scale: number
  slots: readonly Slot[]
  stat: StatKey
}

export interface AffixRoll {
  family: AffixFamilyId
  side: AffixSide
  tier: number                     // 1..8 (8 = Greater, Ancestral only)
  value: number                    // rounded to 2 decimals
}

export interface ItemInstance {
  uid: string                      // crypto-safe random or `${Date.now()}-${n}` (deterministic in tests via injected rng)
  baseId: BaseId
  ilvl: number                     // 1..73
  rarity: Rarity
  affixes: AffixRoll[]             // prefix<=3 & suffix<=3; rare 4-6; magic 1-2; normal 0; unique/set: fixed modifiers + 0-2 rolled
  uniqueId?: string                // present iff rarity==='unique' (data.ts UNIQUES key)
  setId?: string                   // present iff rarity==='set' (data.ts SETS key)
  locked?: boolean                 // Pack lock; crafting respects it
}

// Structural journey view used by items/* (so items/* never imports journey.ts).
export interface JourneyLike {
  equipped: Partial<Record<Slot, ItemInstance>>
  stash: ItemInstance[]
  inventory: Record<string, number>
  level: number
  pity: { elite: number }
}

// Unique and set hook names (SPEC2 §15.3). Hook logic lives in items/uniques.ts (T1), which re-exports this type.
export const HOOK_IDS = [
  'parry_window_plus', 'riposte_x3', 'rear_bonus_1_5', 'sunburst_power_plus', 'storm_double',
  'block_full', 'slip_stamina', 'sail_speed_plus', 'xp_gold_split', 'shockwave_on_knock',
  'kill_pulse', 'life_on_kill', 'feint_refund_crit', 'tide_grapple_pulse',
] as const
export type HookId = (typeof HOOK_IDS)[number]

export interface UniqueDef {
  id: string
  name: string
  baseId: BaseId                   // must exist in BASES; the item's base must match
  mods: readonly StatMod[]         // fixed modifiers (may be empty when the hook carries the effect)
  hook: HookId
}

export interface SetDef {
  id: string
  name: string
  allowedBases: readonly BaseId[]  // exactly 3 pieces
  twoPiece: readonly StatMod[]     // applies at 2 worn pieces
  threePiece: readonly StatMod[]   // applies at 3 worn pieces, on top of twoPiece (cumulative)
}

// Crafting materials and orbs. An orb is a material: OrbId is the orb_* material id (SPEC2 §7.4).
export const ORB_IDS = [
  'orb_transmute', 'orb_augment', 'orb_alchemy', 'orb_regal', 'orb_exalt',
  'orb_chaos', 'orb_annul', 'orb_scour', 'orb_ancestral',
] as const
export type OrbId = (typeof ORB_IDS)[number]
export const MATERIAL_IDS = [
  'tidestone', 'sigil_shard', 'ember_shard', ...ORB_IDS,
] as const
export type MaterialId = (typeof MATERIAL_IDS)[number]
