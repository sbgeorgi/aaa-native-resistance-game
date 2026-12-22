// Item data (SPEC2 §6.2-6.7, §7.1, §7.3, §7.4). Pure data and lookups: no runtime deps beyond progression.ts.
import { ANCESTRAL_MIN_ILVL } from '../progression'
import type {
  AffixFamilyDef, AffixKind, AspectDef, BaseDef, BaseFamilyDef, BaseId, GemDef, InvocationDef, MaterialId, OrbId, Rarity, RiteDef, SetDef,
  Slot, StatMod, TemperManualDef, UniqueDef,
} from './types'
import { NEW_AFFIX_FAMILIES, withMeta } from './data/affixes'
import { ASPECTS } from './data/aspects'
import { BASE_FAMILIES, BASE_PATCH, NEW_BASES } from './data/bases'
import { GEMS, INVOCATIONS, RITES } from './data/socketables'
import { TEMPER_MANUALS } from './data/tempers'
import { ARMORY2_UNIQUES, MYTHIC_UNIQUES, NEW_SETS, NEW_UNIQUES, patchUnique } from './data/uniques'

// 0.19: the data/ files hold the Armory content. This file keeps the 0.17 tables (ids are save data: never rename or remove one)
// and joins both, so every consumer still imports from './data'.
export { ASPECTS, ASPECT_SLOTS, aspectSlots } from './data/aspects'
export { BOSS_LEDGER } from './data/uniques'
export { BASE_FAMILIES } from './data/bases'
export { GEMS, INVOCATIONS, RITES, SOCKET_MAX, socketKind } from './data/socketables'
export { MW_COST, TEMPER_CHARGES, TEMPER_MANUALS, TEMPER_MAX } from './data/tempers'

// ---------- bases (§6.4): 7 weapons (catalog.ts:1-43 order) + 27 others = 34 ----------
const W = (i: number, id: string, name: string, reqLevel: number, icon: string): BaseDef => ({
  id, slot: 'weapon', name, reqLevel, implicit: { kind: 'weaponPower', weaponIndex: i }, weaponSchool: i, icon,
})
const S = (id: string, slot: Slot, name: string, reqLevel: number, stat: StatMod['stat'], value: number, icon: string): BaseDef =>
  ({ id, slot, name, reqLevel, implicit: { kind: 'stat', stat, value }, icon })

const OLD_BASES: readonly BaseDef[] = [
  W(0, 'w_tidecall', 'Tidecall Staff', 3, 'WandSparkles'),
  W(1, 'w_macana', 'Macana', 1, 'Hammer'),
  W(2, 'w_azagaya', 'Azagaya', 1, 'Slash'),
  W(3, 'w_guayacan', 'Guayacán Bow', 6, 'Crosshair'),
  W(4, 'w_pedernal', 'Pedernal', 9, 'Feather'),
  W(5, 'w_atlatl', 'Sunfire Atlatl', 14, 'Sun'),
  W(6, 'w_toledo', 'Toledo Sabre', 18, 'Sword'),
  S('o_targe', 'offhand', 'Targe', 1, 'dmgRed', 4, 'Shield'),
  S('o_buckler', 'offhand', 'Buckler', 4, 'attackSpeed', 4, 'ShieldHalf'),
  S('o_tideshield', 'offhand', 'Tide Shield', 12, 'lifeInc', 6, 'Shield'),
  S('o_coralguard', 'offhand', 'Coral Guard', 20, 'spirit', 8, 'Shield'),
  S('h_cap', 'helm', 'Cap', 1, 'spirit', 3, 'HardHat'),
  S('h_hood', 'helm', 'Hood', 6, 'lifeInc', 4, 'HardHat'),
  S('h_helm', 'helm', 'Helm', 14, 'dmgRed', 3, 'HardHat'),
  S('h_crown', 'helm', 'Crown', 26, 'spirit', 10, 'Crown'),
  S('c_jerkin', 'chest', 'Jerkin', 1, 'stamina', 6, 'Shirt'),
  S('c_mail', 'chest', 'Mail', 10, 'lifeInc', 8, 'Shirt'),
  S('c_coat', 'chest', 'Coat', 18, 'dmgRed', 5, 'Shirt'),
  S('c_breaker', 'chest', 'Breaker Cuirass', 28, 'stamina', 14, 'Shirt'),
  S('g_hand_wrap', 'gloves', 'Hand Wrap', 1, 'critChance', 2, 'Hand'),
  S('g_grip', 'gloves', 'Grip', 8, 'attackSpeed', 4, 'Hand'),
  S('g_gauntlet', 'gloves', 'Gauntlet', 16, 'dmgInc', 4, 'Hand'),
  S('g_lodestone', 'gloves', 'Lodestone Gloves', 24, 'spiritCostRed', 5, 'Hand'),
  S('b_sandal', 'boots', 'Sandals', 1, 'moveSpeed', 4, 'Footprints'),
  S('b_hide', 'boots', 'Hide Boots', 9, 'stamina', 6, 'Footprints'),
  S('b_sea_leather', 'boots', 'Sea-leather Boots', 17, 'moveSpeed', 8, 'Footprints'),
  S('b_surf', 'boots', 'Surf Boots', 30, 'staminaRegen', 8, 'Footprints'),
  S('a_shell', 'amulet', 'Shell Amulet', 1, 'lifeOnHit', 2, 'Shell'),
  S('a_tooth', 'amulet', 'Tooth Amulet', 12, 'goldFind', 6, 'Gem'),
  S('a_pearl', 'amulet', 'Pearl Amulet', 22, 'xpGain', 8, 'Gem'),
  S('r_brass', 'ring1', 'Brass Ring', 1, 'goldFind', 4, 'CircleDot'),
  S('r_coral', 'ring1', 'Coral Ring', 10, 'lifeInc', 3, 'CircleDot'),
  S('r_jade', 'ring1', 'Jade Ring', 20, 'stormGain', 5, 'CircleDot'),
  S('r_ember', 'ring1', 'Ember Ring', 28, 'dmgInc', 4, 'CircleDot'),
]
// Lookups by id from save data are null-prototype maps: an id like 'constructor' or '__proto__' finds nothing (review C1 hole)
const byId = <T extends { id: string }>(list: readonly T[]): Record<string, T> =>
  Object.assign(Object.create(null) as Record<string, T>, Object.fromEntries(list.map((x) => [x.id, x])))
export const BASES: readonly BaseDef[] = [...OLD_BASES.map((b) => ({ ...b, ...BASE_PATCH[b.id] })), ...NEW_BASES]
export const BASE_BY_ID: Readonly<Record<BaseId, BaseDef>> = byId(BASES)
export const FAMILY_BY_ID: Readonly<Record<string, BaseFamilyDef>> = byId(BASE_FAMILIES)
export const ASPECT_BY_ID: Readonly<Record<string, AspectDef>> = byId(ASPECTS)
export const GEM_BY_ID: Readonly<Record<string, GemDef>> = byId(GEMS)
export const RITE_BY_ID: Readonly<Record<string, RiteDef>> = byId(RITES)
export const INVOCATION_BY_ID: Readonly<Record<string, InvocationDef>> = byId(INVOCATIONS)
export const MANUAL_BY_ID: Readonly<Record<string, TemperManualDef>> = byId(TEMPER_MANUALS)

const RING_SLOTS: readonly Slot[] = ['ring1', 'ring2']
// Ring bases carry 'ring1' and fit either ring slot. Every other base fits only its own slot.
export function baseFitsSlot(base: BaseDef, slot: Slot): boolean {
  return base.slot === slot || (RING_SLOTS.includes(base.slot) && RING_SLOTS.includes(slot))
}

// ---------- affix families (§6.3) ----------
const P = 'prefix' as const
const SF = 'suffix' as const
const fam = (id: string, side: 'prefix' | 'suffix', kind: AffixKind, scale: number, slots: readonly Slot[]): AffixFamilyDef =>
  ({ id, side, kind, scale, slots, stat: id as AffixFamilyDef['stat'] })
export const AFFIX_FAMILIES: readonly AffixFamilyDef[] = [
  fam('dmgInc', P, 'pct', 1.0, ['weapon', 'offhand', 'gloves', 'amulet', 'ring1', 'ring2']),
  fam('lifeInc', P, 'pct', 1.0, ['helm', 'chest', 'legs', 'boots', 'gloves', 'amulet', 'ring1', 'ring2']),
  fam('critChance', P, 'pct', 0.4, ['weapon', 'gloves', 'amulet', 'ring1', 'ring2']),
  fam('critDamage', P, 'pct', 1.5, ['weapon', 'amulet']),
  fam('attackSpeed', P, 'pct', 0.5, ['weapon', 'gloves', 'boots']),
  fam('blockMit', P, 'pct', 0.8, ['offhand', 'chest', 'legs']),
  fam('parryWindow', P, 'pct', 0.6, ['offhand', 'helm', 'weapon']),
  fam('riposteDmg', P, 'pct', 1.0, ['weapon', 'offhand']),
  fam('spirit', SF, 'flatSpirit', 1.0, ['helm', 'amulet', 'ring1', 'ring2']),
  fam('stamina', SF, 'flatStamina', 1.0, ['chest', 'gloves', 'legs', 'boots']),
  fam('moveSpeed', SF, 'pct', 0.6, ['boots']),
  fam('dmgRed', SF, 'pct', 0.8, ['helm', 'chest', 'legs', 'offhand']),
  fam('lifeOnHit', SF, 'flatKill', 1.0, ['amulet', 'ring1', 'ring2']),
  fam('goldFind', SF, 'pct', 2.0, ['amulet', 'ring1', 'ring2']),
  fam('magicFind', SF, 'pct', 1.0, ['amulet', 'ring1', 'ring2']), // M3: scale 1.0, cap 60 (progression.ts)
  fam('xpGain', SF, 'pct', 1.0, ['amulet', 'ring1', 'ring2']),
  fam('spiritCostRed', SF, 'pct', 0.6, ['gloves', 'ring1', 'ring2']),
  fam('staminaCostRed', SF, 'pct', 0.6, ['gloves', 'legs', 'boots']),
  fam('staminaRegen', SF, 'pct', 1.0, ['boots', 'legs', 'chest']),
  fam('stormGain', SF, 'pct', 1.5, ['amulet', 'ring1', 'ring2']),
  ...NEW_AFFIX_FAMILIES,
].map(withMeta)
export const AFFIX_FAMILY_BY_ID: Readonly<Record<string, AffixFamilyDef>> = byId(AFFIX_FAMILIES)

// Tier gates: tier t is eligible at ilvl >= gate. Tier 8 (Greater) gate equals the Ancestral gate (lead H2).
export const AFFIX_TIER_GATES = [1, 6, 12, 20, 30, 42, 56] as const
export const GREATER_TIER_GATE = ANCESTRAL_MIN_ILVL
// Roll range per tier (index 0 = tier 1) before family scale. Tier 8 is dmgInc only (GREATER_DMG_RANGE).
export const AFFIX_TIER_RANGES: Record<AffixKind, readonly (readonly [number, number])[]> = {
  pct: [[2, 4], [4, 7], [7, 10], [10, 13], [13, 17], [17, 22], [22, 28]],
  flatSpirit: [[2, 4], [4, 7], [7, 11], [11, 16], [16, 22], [22, 28], [28, 36]],
  flatStamina: [[3, 6], [6, 10], [10, 15], [15, 22], [22, 30], [30, 40], [40, 52]],
  flatKill: [[1, 2], [2, 3], [3, 4], [4, 6], [6, 8], [8, 10], [10, 13]],
  flatAttr: [[2, 4], [4, 7], [7, 10], [10, 14], [14, 19], [19, 25], [25, 32]],
  flatArmor: [[3, 6], [6, 10], [10, 16], [16, 24], [24, 34], [34, 46], [46, 60]],
  flatLife: [[6, 10], [10, 16], [16, 24], [24, 36], [36, 52], [52, 72], [72, 100]],
  // tenet kinds (spec 3.5)
  chance: [[4, 6], [6, 9], [9, 12], [12, 16], [16, 20], [20, 25], [25, 30]],
  tenths: [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 8], [8, 10]],
  smallPct: [[0.4, 0.7], [0.7, 1.0], [1.0, 1.4], [1.4, 1.9], [1.9, 2.5], [2.5, 3.2], [3.2, 4.0]],
  bridge: [[0.5, 0.8], [0.8, 1.2], [1.2, 1.7], [1.7, 2.3], [2.3, 3.0], [3.0, 3.8], [3.8, 4.8]],
  exec: [[2, 3], [3, 4], [4, 5], [5, 6.5], [6.5, 8], [8, 10], [10, 12]],
}
// 0.19: any family can roll Greater (tier 8) at the Ancestral gate: its tier-7 range x GREATER_MULT. dmgInc keeps GREATER_DMG_RANGE.
export const GREATER_MULT = 1.25
export const GREATER_CHANCE = 0.06 // per affix on a rare or better item at ilvl >= GREATER_TIER_GATE
export const GREATER_DMG_RANGE: readonly [number, number] = [28, 34]

// Legal value range of a tier (value = tier range x family scale). Tier 8 (Greater): dmgInc keeps GREATER_DMG_RANGE; every other
// family is its tier-7 range x GREATER_MULT. Null for an unknown tier.
export function valueRange(fam: AffixFamilyDef, tier: number): readonly [number, number] | null {
  if (!Number.isInteger(tier) || tier < 1 || tier > 8) return null
  if (tier === 8 && fam.id === 'dmgInc') return [GREATER_DMG_RANGE[0] * fam.scale, GREATER_DMG_RANGE[1] * fam.scale]
  const [lo, hi] = AFFIX_TIER_RANGES[fam.kind][tier === 8 ? 6 : tier - 1]
  const m = tier === 8 ? GREATER_MULT : 1
  return [lo * m * fam.scale, hi * m * fam.scale]
}

// ---------- uniques (§6.6, with lead H12/H15/H16 applied; 14 entries) ----------
export const UNIQUES: readonly UniqueDef[] = [
  { id: 'tidewarden_gauntlets', name: 'Tidewarden Gauntlets', baseId: 'g_gauntlet', mods: [{ stat: 'parryWindow', value: 12 }, { stat: 'dmgRed', value: 4 }], hook: 'parry_window_plus' },
  { id: 'undertow_blade', name: 'Undertow Blade', baseId: 'w_macana', mods: [{ stat: 'dmgInc', value: 10 }], hook: 'riposte_x3' },
  { id: 'rearhook_azagaya', name: 'Rearhook Azagaya', baseId: 'w_azagaya', mods: [{ stat: 'dmgInc', value: 12 }, { stat: 'critChance', value: 8 }], hook: 'rear_bonus_1_5' },
  { id: 'sunfire_crown', name: 'Sunfire Crown', baseId: 'h_crown', mods: [{ stat: 'spirit', value: 25 }, { stat: 'spiritCostRed', value: 20 }], hook: 'sunburst_power_plus' },
  { id: 'stormwake_cloak', name: 'Stormwake Cloak', baseId: 'c_breaker', mods: [{ stat: 'stamina', value: 30 }, { stat: 'stormGain', value: 30 }], hook: 'storm_double' },
  { id: 'ironclad_bulwark', name: 'Ironclad Bulwark', baseId: 'o_targe', mods: [{ stat: 'blockMit', value: 30 }, { stat: 'dmgRed', value: 6 }], hook: 'block_full' },
  { id: 'pedernal_stealth_gloves', name: 'Pedernal Stealth Gloves', baseId: 'g_hand_wrap', mods: [{ stat: 'staminaCostRed', value: 25 }, { stat: 'attackSpeed', value: 10 }], hook: 'slip_stamina' },
  { id: 'tide_pilot_compass', name: 'Tide Pilot’s Compass', baseId: 'r_jade', mods: [{ stat: 'stormGain', value: 15 }], hook: 'sail_speed_plus' },
  { id: 'ledger_of_the_drowned', name: 'Ledger of the Drowned', baseId: 'a_pearl', mods: [{ stat: 'xpGain', value: 40 }, { stat: 'goldFind', value: 30 }], hook: 'xp_gold_split' },
  { id: 'gavel_solar_shockwave', name: 'Gavel of the Solar Shockwave', baseId: 'w_guayacan', mods: [{ stat: 'dmgInc', value: 20 }], hook: 'shockwave_on_knock' },
  { id: 'salt_baron_oar', name: 'Salt Baron’s Oar', baseId: 'w_pedernal', mods: [{ stat: 'critDamage', value: 40 }, { stat: 'dmgInc', value: 8 }], hook: 'kill_pulse' },
  { id: 'fray_toribio_mask', name: 'Fray Toribio’s Mask', baseId: 'h_hood', mods: [{ stat: 'lifeOnHit', value: 6 }, { stat: 'dmgRed', value: 5 }], hook: 'life_on_kill' },
  // H15 additions. No fixed numbers exist in the spec: modifiers are empty and the hook carries the effect (open item).
  { id: 'feintmaster_sabre', name: 'Feintmaster’s Sabre', baseId: 'w_toledo', mods: [], hook: 'feint_refund_crit' },
  { id: 'tidepath_shell', name: 'Tidepath Shell', baseId: 'a_shell', mods: [], hook: 'tide_grapple_pulse' },
  ...NEW_UNIQUES.map((u) => patchUnique(u, BASE_BY_ID[u.baseId].slot)),
  ...ARMORY2_UNIQUES,
  ...MYTHIC_UNIQUES,
]
export const UNIQUE_BY_ID: Readonly<Record<string, UniqueDef>> = byId(UNIQUES)
// The set an item counts toward: a set item's own, or its unique's.
export const setIdOf = (item: { setId?: string; uniqueId?: string }): string | undefined => item.setId ?? (item.uniqueId ? UNIQUE_BY_ID[item.uniqueId]?.set : undefined)

// ---------- sets (§6.7; 4 sets, 3 pieces each; threePiece is cumulative with twoPiece) ----------
export const SETS: readonly SetDef[] = [
  { id: 'sovereign_tide', name: 'Sovereign Tide', allowedBases: ['o_tideshield', 'h_helm', 'c_mail'], twoPiece: [{ stat: 'lifeInc', value: 8 }], threePiece: [{ stat: 'dmgRed', value: 4 }, { stat: 'lifeOnHit', value: 3 }] },
  { id: 'sunline', name: 'Sunline', allowedBases: ['h_crown', 'a_pearl', 'r_ember'], twoPiece: [{ stat: 'spirit', value: 10 }], threePiece: [{ stat: 'spiritCostRed', value: 12 }, { stat: 'dmgInc', value: 6 }] },
  { id: 'reef_runner', name: 'Reef Runner', allowedBases: ['b_sea_leather', 'c_coat', 'r_coral'], twoPiece: [{ stat: 'moveSpeed', value: 8 }], threePiece: [{ stat: 'staminaRegen', value: 20 }] },
  { id: 'drowned_rite', name: 'Drowned Rite', allowedBases: ['g_grip', 'o_buckler', 'a_tooth'], twoPiece: [{ stat: 'attackSpeed', value: 6 }], threePiece: [{ stat: 'goldFind', value: 15 }, { stat: 'critChance', value: 4 }] },
  ...NEW_SETS,
]
export const SET_BY_ID: Readonly<Record<string, SetDef>> = byId(SETS)

// ---------- materials and orbs (§7.1, §7.4) ----------
export const MATERIALS: readonly { id: MaterialId; name: string }[] = [
  { id: 'tidestone', name: 'Tidestone' },
  { id: 'sigil_shard', name: 'Sigil shard' },
  { id: 'ember_shard', name: 'Ember shard' },
  { id: 'orb_transmute', name: 'Tideglass Etching' },
  { id: 'orb_augment', name: 'Tideglass Mending' },
  { id: 'orb_alchemy', name: 'Sunstone Seal' },
  { id: 'orb_regal', name: 'Guanin Inlay' },
  { id: 'orb_exalt', name: 'Master’s Etch' },
  { id: 'orb_chaos', name: 'Riptide' },
  { id: 'orb_annul', name: 'Obsidian Shard' },
  { id: 'orb_scour', name: 'Salt Scour' },
  { id: 'orb_ancestral', name: 'Forebears’ Pearl' },
  { id: 'orb_divine', name: 'Pearl of Returning' },
  { id: 'prism', name: 'Tide Prism' },
  { id: 'essence', name: 'Reef Essence' },
  { id: 'whetstone', name: 'Reef Whetstone' },
  { id: 'mw_coral', name: 'Coral Ingot' },
  { id: 'mw_guanin', name: 'Guanín Leaf' },
  { id: 'mw_sunstone', name: 'Sunstone Core' },
]
export const ORBS: readonly { id: OrbId; name: string }[] = MATERIALS.filter((m) => m.id.startsWith('orb_')) as { id: OrbId; name: string }[]

// Ember Brand lines (spec 5.2): one gain with one cost, or a plain gain. dmgMore is the only place a more entry is authored on an item.
export interface EmberLine { id: string; name: string; mods: readonly StatMod[] }
export const EMBER_LINES: readonly EmberLine[] = [
  { id: 'hunger_reef', name: 'Hunger of the Reef', mods: [{ stat: 'dmgMore', value: 12, more: true }, { stat: 'healInc', value: -25 }] },
  { id: 'thin_veil', name: 'Thin Veil', mods: [{ stat: 'critDamage', value: 35 }, { stat: 'dmgRed', value: -8 }] },
  { id: 'heavy_tide', name: 'Heavy Tide', mods: [{ stat: 'armorInc', value: 40 }, { stat: 'moveSpeed', value: -8 }] },
  { id: 'stormbound', name: 'Stormbound', mods: [{ stat: 'stormGain', value: 35 }, { stat: 'staminaRegen', value: -25 }] },
  { id: 'hollow_calm', name: 'Hollow Calm', mods: [{ stat: 'cooldownRed', value: 10 }, { stat: 'spiritCostRed', value: -30 }] },
  { id: 'deep_root', name: 'Deep Root', mods: [{ stat: 'life', value: 60 }] },
  { id: 'kindled', name: 'Kindled', mods: [{ stat: 'skillCrit', value: 8 }] },
  { id: 'long_wake', name: 'Long Wake', mods: [{ stat: 'might', value: 3 }, { stat: 'grace', value: 3 }, { stat: 'lore', value: 3 }, { stat: 'resolve', value: 3 }] },
]
export const EMBER_LINE_BY_ID: Readonly<Record<string, EmberLine>> = byId(EMBER_LINES)

// Tidestones returned per salvaged item (§7.3, C salvage column).
export const SALVAGE_TIDESTONES: Readonly<Record<Rarity, number>> = { normal: 1, magic: 2, rare: 5, legendary: 9, set: 12, unique: 14, ancestral: 30 }

// ---------- rarity colours (A itemization.ts:226-233; ancestral DESIGN) ----------
export const RARITY_COLORS: Readonly<Record<Rarity, { hex: string; bg: string; border: string; label: string; beam: number }>> = {
  normal: { hex: '#d8d5cc', bg: 'rgba(216,213,204,0.08)', border: '#757268', label: 'Normal', beam: 0xd8d5cc },
  magic: { hex: '#6da8ff', bg: 'rgba(82,148,255,0.12)', border: '#467ad6', label: 'Magic', beam: 0x5c9eff },
  rare: { hex: '#ffd659', bg: 'rgba(255,214,89,0.13)', border: '#cfa22b', label: 'Rare', beam: 0xffd24c },
  legendary: { hex: '#ff8e3c', bg: 'rgba(255,132,48,0.15)', border: '#d96b1f', label: 'Legendary', beam: 0xff7b29 },
  set: { hex: '#3ee88a', bg: 'rgba(46,222,126,0.13)', border: '#26b368', label: 'Sovereign Set', beam: 0x35e884 },
  unique: { hex: '#e2b877', bg: 'rgba(226,184,119,0.16)', border: '#b08a4c', label: 'Unique', beam: 0xe8c58a },
  ancestral: { hex: '#ff3dbd', bg: 'rgba(255,61,189,0.15)', border: '#d12a9a', label: 'Ancestral', beam: 0xff3dbd },
}
