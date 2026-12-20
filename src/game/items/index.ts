// Public API of the items module (SPEC2 §15.4). Nothing outside src/game/items imports the internal files directly.
export { aggregateStats, compareItemWithEquipped, targetSlot } from './stats'
export type { Aggregate, Stats } from './stats'
export { rollItem, rollRarity, validateItem, affixBounds, affixCapacity } from './generate'
export type { RollOpts, Kind } from './generate'
export { applyOrb, applySigil, equipItem, pityForce, recordKill, salvageItem } from './craft'
export { applyHook, hookActive } from './uniques'
export type { HookCtx } from './uniques'
export {
  STAT_KEYS, SLOTS, RARITIES_ORDER, HOOK_IDS, ORB_IDS, MATERIAL_IDS,
} from './types'
export type {
  StatKey, Slot, Rarity, BaseId, AffixFamilyId, AffixRoll, AffixSide, AffixKind, ItemInstance, JourneyLike,
  HookId, OrbId, MaterialId, BaseDef, UniqueDef, SetDef, Implicit, StatMod,
} from './types'
export {
  BASES, BASE_BY_ID, baseFitsSlot, AFFIX_FAMILIES, AFFIX_FAMILY_BY_ID, UNIQUES, UNIQUE_BY_ID, SETS, SET_BY_ID,
  MATERIALS, ORBS, RARITY_COLORS, SALVAGE_TIDESTONES,
} from './data'
