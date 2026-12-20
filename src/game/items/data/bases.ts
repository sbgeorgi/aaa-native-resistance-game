// 0.19 base items. NEW_BASES joins the 34 bases of data.ts; BASE_PATCH gives those 34 their family, tier, weight and armour.
// Grid: every family has tiers 1..5. A cell not held by a 0.17 base (BASE_PATCH) has the id `${family}_${tier}`, e.g. helm_plate_3.
// Jewellery is not a grid: 10 amulets and 12 rings with their own ids.
import type { ArmorWeight, BaseDef, BaseFamilyDef, BaseId, Slot } from '../types'

// Lowest character level of each tier (a 0.17 base keeps its own reqLevel).
export const TIER_REQ: readonly number[] = [1, 12, 24, 38, 52]
// Armour at ilvl 1 and tier 1; a tier adds 10%. Off-hands use the offhand row.
export const BASE_ARMOR: Readonly<Partial<Record<Slot, Record<ArmorWeight, number>>>> = {
  chest: { cloth: 6, hide: 10, plate: 16 },
  helm: { cloth: 4, hide: 7, plate: 11 },
  legs: { cloth: 5, hide: 8, plate: 13 },
  gloves: { cloth: 3, hide: 5, plate: 8 },
  boots: { cloth: 3, hide: 5, plate: 8 },
  offhand: { cloth: 2, hide: 6, plate: 10 },
}
export const tierArmor = (slot: Slot, weight: ArmorWeight, tier: number) => Math.round((BASE_ARMOR[slot]?.[weight] ?? 0) * (1 + 0.1 * (tier - 1)))

export const BASE_FAMILIES: readonly BaseFamilyDef[] = [
  { id: 'w_tidecall', slot: 'weapon', name: 'Tidecall Staff', attr: 'lore' },
  { id: 'w_macana', slot: 'weapon', name: 'Macana', attr: 'might' },
  { id: 'w_azagaya', slot: 'weapon', name: 'Azagaya', attr: 'grace' },
  { id: 'w_guayacan', slot: 'weapon', name: 'Guayacán Bow', attr: 'grace' },
  { id: 'w_pedernal', slot: 'weapon', name: 'Pedernal', attr: 'grace' },
  { id: 'w_atlatl', slot: 'weapon', name: 'Sunfire Atlatl', attr: 'lore' },
  { id: 'w_toledo', slot: 'weapon', name: 'Toledo Sabre', attr: 'might' },
  { id: 'off_shield', slot: 'offhand', name: 'Shield', weight: 'plate', attr: 'might' },
  { id: 'off_buckler', slot: 'offhand', name: 'Buckler', weight: 'hide', attr: 'grace' },
  { id: 'off_totem', slot: 'offhand', name: 'Totem', weight: 'cloth', attr: 'lore' },
  { id: 'helm_cloth', slot: 'helm', name: 'Woven Helm', weight: 'cloth', attr: 'lore' },
  { id: 'helm_hide', slot: 'helm', name: 'Hide Helm', weight: 'hide', attr: 'grace' },
  { id: 'helm_plate', slot: 'helm', name: 'Plated Helm', weight: 'plate', attr: 'might' },
  { id: 'chest_cloth', slot: 'chest', name: 'Woven Chest', weight: 'cloth', attr: 'lore' },
  { id: 'chest_hide', slot: 'chest', name: 'Hide Chest', weight: 'hide', attr: 'grace' },
  { id: 'chest_plate', slot: 'chest', name: 'Plated Chest', weight: 'plate', attr: 'might' },
  { id: 'gloves_cloth', slot: 'gloves', name: 'Woven Gloves', weight: 'cloth', attr: 'lore' },
  { id: 'gloves_hide', slot: 'gloves', name: 'Hide Gloves', weight: 'hide', attr: 'grace' },
  { id: 'gloves_plate', slot: 'gloves', name: 'Plated Gloves', weight: 'plate', attr: 'might' },
  { id: 'legs_cloth', slot: 'legs', name: 'Woven Legs', weight: 'cloth', attr: 'lore' },
  { id: 'legs_hide', slot: 'legs', name: 'Hide Legs', weight: 'hide', attr: 'grace' },
  { id: 'legs_plate', slot: 'legs', name: 'Plated Legs', weight: 'plate', attr: 'might' },
  { id: 'boots_cloth', slot: 'boots', name: 'Woven Boots', weight: 'cloth', attr: 'lore' },
  { id: 'boots_hide', slot: 'boots', name: 'Hide Boots', weight: 'hide', attr: 'grace' },
  { id: 'boots_plate', slot: 'boots', name: 'Plated Boots', weight: 'plate', attr: 'might' },
  { id: 'amulet', slot: 'amulet', name: 'Amulet' },
  { id: 'ring', slot: 'ring1', name: 'Ring' },
]
export const BASE_PATCH: Readonly<Record<BaseId, Partial<BaseDef>>> = {
  w_tidecall: { family: 'w_tidecall', tier: 1 },
  w_macana: { family: 'w_macana', tier: 1 },
  w_azagaya: { family: 'w_azagaya', tier: 1 },
  w_guayacan: { family: 'w_guayacan', tier: 1 },
  w_pedernal: { family: 'w_pedernal', tier: 1 },
  w_atlatl: { family: 'w_atlatl', tier: 1 },
  w_toledo: { family: 'w_toledo', tier: 1 },
  o_targe: { family: 'off_shield', tier: 1, weight: 'plate', armor: 10 },
  o_buckler: { family: 'off_buckler', tier: 1, weight: 'hide', armor: 6 },
  o_tideshield: { family: 'off_shield', tier: 2, weight: 'plate', armor: 11 },
  o_coralguard: { family: 'off_totem', tier: 2, weight: 'cloth', armor: 2 },
  h_cap: { family: 'helm_cloth', tier: 1, weight: 'cloth', armor: 4 },
  h_hood: { family: 'helm_hide', tier: 1, weight: 'hide', armor: 7 },
  h_helm: { family: 'helm_plate', tier: 2, weight: 'plate', armor: 12 },
  h_crown: { family: 'helm_cloth', tier: 3, weight: 'cloth', armor: 5 },
  c_jerkin: { family: 'chest_hide', tier: 1, weight: 'hide', armor: 10 },
  c_mail: { family: 'chest_plate', tier: 1, weight: 'plate', armor: 16 },
  c_coat: { family: 'chest_hide', tier: 2, weight: 'hide', armor: 11 },
  c_breaker: { family: 'chest_plate', tier: 3, weight: 'plate', armor: 19 },
  g_hand_wrap: { family: 'gloves_cloth', tier: 1, weight: 'cloth', armor: 3 },
  g_grip: { family: 'gloves_hide', tier: 1, weight: 'hide', armor: 5 },
  g_gauntlet: { family: 'gloves_plate', tier: 2, weight: 'plate', armor: 9 },
  g_lodestone: { family: 'gloves_cloth', tier: 3, weight: 'cloth', armor: 4 },
  b_sandal: { family: 'boots_cloth', tier: 1, weight: 'cloth', armor: 3 },
  b_hide: { family: 'boots_hide', tier: 1, weight: 'hide', armor: 5 },
  b_sea_leather: { family: 'boots_hide', tier: 2, weight: 'hide', armor: 6 },
  b_surf: { family: 'boots_hide', tier: 3, weight: 'hide', armor: 6 },
  a_shell: { family: 'amulet', tier: 1 },
  a_tooth: { family: 'amulet', tier: 2 },
  a_pearl: { family: 'amulet', tier: 2 },
  r_brass: { family: 'ring', tier: 1 },
  r_coral: { family: 'ring', tier: 1 },
  r_jade: { family: 'ring', tier: 2 },
  r_ember: { family: 'ring', tier: 3 },
}
export const NEW_BASES: readonly BaseDef[] = []
