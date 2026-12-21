// Public API of the items module (SPEC2 §15.4). Nothing outside src/game/items imports the internal files directly.
export { aggregateStats, compareItemWithEquipped, targetSlot } from './stats'
export type { Aggregate, Stats } from './stats'
export { rollItem, rollRarity, validateItem, affixBounds, affixCapacity } from './generate'
export type { RollOpts, Kind } from './generate'
export {
  applyOrb, applySigil, brandItem, brandOutcome, craftRng, enchantCandidates, enchantPick, enchantReveal, equipItem, focusAffix, fee, hash32, isMythic, mulberry32,
  pityForce, polishAffix, recordDrop, salvageItem, sealAffix, unequipItem, BRAND_ODDS, RARITY_FEE,
} from './craft'
export { BRAND_OUTCOMES, CRAFT_LIMIT, OVERFLOW_MULT } from './generate'
export { itemOk } from './migrate'
export { rangedMods } from './generate'
export {
  rollDrop, rollCache, grantCache, takeCard, vendorOf, vendorRack, newStock, rackPrice, restockPrice, cachePrice, buyRack, restockRack, buyCache, filterHides, newFirstRun,
  cleanRewards, FILTER_HELP, FILTER_LABEL, FILTER_OFFER_LEVEL, nextLootFilter, FIRST_DROPS, CACHE_CARDS, CACHES_MAX, RACK_SIZE,
} from './rewards'
export { applyHook, hookActive, ECHO_CHANCE, ECHO_POWER, FIFTH_NOVA, LONG_STORM_KILL, LAST_BREATH_HEAL, LAST_BREATH_CD } from './uniques'
export type { HookCtx } from './uniques'
export {
  STAT_KEYS, SLOTS, RARITIES_ORDER, HOOK_IDS, ORB_IDS, MATERIAL_IDS, LOOT_FILTERS,
} from './types'
export type {
  StatKey, Slot, Rarity, BaseId, AffixFamilyId, AffixRoll, AffixSide, AffixKind, ItemInstance, JourneyLike,
  HookId, OrbId, MaterialId, BaseDef, UniqueDef, SetDef, Implicit, StatMod, BrandOutcome, CraftHeat, MoreClass, MoreEntry, SkillId, LootFilter, FirstRun, VendorState,
} from './types'
export {
  BASES, BASE_BY_ID, baseFitsSlot, AFFIX_FAMILIES, AFFIX_FAMILY_BY_ID, UNIQUES, UNIQUE_BY_ID, SETS, SET_BY_ID,
  MATERIALS, ORBS, RARITY_COLORS, SALVAGE_TIDESTONES, EMBER_LINES, EMBER_LINE_BY_ID,
} from './data'
// ---- 0.19 Armory ----
export {
  aspectValues, attrPointsLeft, attrPointsTotal, armorReduction, computeStats, glyphWord, headline, itemArmor, itemMods, itemPower, weaponPower, rollQuality, affixLevel, itemPerfection, isSovereign,
  mwMult, resolveStats, ATTR_LABEL, ATTR_RULES, AWAKENINGS, CAPS, MORE_CAP, MORE_CLASS_CAP, moreBreakdown, moreMult, GLYPH_WORD_MAX, MAIN_ATTR_DMG, MW_MAX_RANK, SCHOOL_ATTR,
} from './stats'
export type { Awakening, CondMod, GlyphWord, ProcSource, StatSource, TenetUse } from './stats'
export { activeBuffs, addBuff, fireEvent, isBuff, newProcState, BUFF_SECONDS } from './procs'
export type { Fired, ProcState } from './procs'
export * from './forge'
export * from './labels'
export { ATTR_KEYS, COND_IDS, TARGET_CONDS, EVENT_IDS, EFFECT_IDS, GEM_KINDS, ASPECT_CATEGORIES, TEMPER_CATEGORIES } from './types'
export type {
  AffixTag,
  AttrKey, CondId, EventId, EffectId, Proc, ArmorWeight, BaseFamilyDef, TemperRoll, SocketKind, GemKind, GemDef, RiteDef, InvocationDef,
  AspectCategory, AspectDef, TemperCategory, TemperManualDef, AffixFamilyDef,
} from './types'
export {
  ASPECTS, ASPECT_BY_ID, ASPECT_SLOTS, aspectSlots, BOSS_CHASE, BASE_FAMILIES, FAMILY_BY_ID, GEMS, GEM_BY_ID, RITES, RITE_BY_ID, INVOCATIONS, INVOCATION_BY_ID,
  TEMPER_MANUALS, MANUAL_BY_ID, TEMPER_CHARGES, TEMPER_MAX, MW_COST, SOCKET_MAX, socketKind, GREATER_MULT,
} from './data'
