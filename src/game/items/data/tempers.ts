// 0.19 tempering manuals and masterwork costs.
import type { MaterialId, Slot, TemperManualDef } from '../types'

export const TEMPER_CHARGES = 5
export const TEMPER_MAX = 2

// Pool sizes sit between a tier-5 and a tier-6 affix of the stat (value = AFFIX_TIER_RANGES x family scale). A temper rolls one
// pool entry at random, then a value between lo and hi. Conditional entries follow the SPEC rule on target conditions.
const HANDS: readonly Slot[] = ['weapon', 'offhand']
const TRINKETS: readonly Slot[] = ['gloves', 'amulet', 'ring1', 'ring2']
const WARD: readonly Slot[] = ['helm', 'chest', 'legs', 'offhand']
const FEET: readonly Slot[] = ['boots', 'legs', 'gloves']
export const TEMPER_MANUALS: readonly TemperManualDef[] = [
  // weapons
  { id: 'manual_edge_binding', name: 'Edge-Binding', category: 'weapons', slots: HANDS, pool: [
    { stat: 'dmgInc', lo: 15, hi: 20 }, { stat: 'critChance', lo: 6, hi: 8 }, { stat: 'critDamage', lo: 24, hi: 32 }, { stat: 'attackSpeed', lo: 7, hi: 10 },
  ] },
  { id: 'manual_hunters_balance', name: 'Hunter’s Balance', category: 'weapons', slots: ['weapon'], pool: [
    { stat: 'dmgInc', lo: 24, hi: 32, when: 'vsElite' }, { stat: 'dmgInc', lo: 24, hi: 32, when: 'vsBoss' },
    { stat: 'riposteDmg', lo: 15, hi: 20 }, { stat: 'poiseDmg', lo: 15, hi: 20 },
  ] },
  { id: 'manual_flint_knapping', name: 'Flint-Knapping', category: 'weapons', slots: ['weapon'], pool: [
    { stat: 'critChance', lo: 7, hi: 10, when: 'near' }, { stat: 'dmgInc', lo: 22, hi: 30, when: 'far' },
    { stat: 'skillDmg', lo: 15, hi: 20 }, { stat: 'attackSpeed', lo: 7, hi: 10 },
  ] },
  // offensive
  { id: 'manual_jaguar_fury', name: 'Jaguar Fury', category: 'offensive', slots: TRINKETS, pool: [
    { stat: 'dmgInc', lo: 15, hi: 20 }, { stat: 'critChance', lo: 6, hi: 8 }, { stat: 'critDamage', lo: 24, hi: 32 }, { stat: 'skillDmg', lo: 15, hi: 20 },
  ] },
  { id: 'manual_war_cry', name: 'War Cry', category: 'offensive', slots: TRINKETS, pool: [
    { stat: 'dmgInc', lo: 24, hi: 32, when: 'vsStaggered' }, { stat: 'dmgInc', lo: 22, hi: 30, when: 'afterKill' },
    { stat: 'critChance', lo: 8, hi: 11, when: 'vsWounded' }, { stat: 'poiseDmg', lo: 15, hi: 20 },
  ] },
  { id: 'manual_stormcaller', name: 'Stormcaller', category: 'offensive', slots: TRINKETS, pool: [
    { stat: 'skillDmg', lo: 16, hi: 22 }, { stat: 'stormGain', lo: 22, hi: 30 },
    { stat: 'cooldownRed', lo: 6, hi: 9 }, { stat: 'dmgInc', lo: 22, hi: 30, when: 'afterSkill' },
  ] },
  // defensive
  { id: 'manual_coral_bulwark', name: 'Coral Bulwark', category: 'defensive', slots: WARD, pool: [
    { stat: 'armor', lo: 30, hi: 44 }, { stat: 'armorInc', lo: 14, hi: 20 }, { stat: 'dmgRed', lo: 10, hi: 14 }, { stat: 'blockMit', lo: 12, hi: 17 },
  ] },
  { id: 'manual_ceiba_bark', name: 'Ceiba Bark', category: 'defensive', slots: ['helm', 'chest', 'legs'], pool: [
    { stat: 'lifeInc', lo: 15, hi: 20 }, { stat: 'resolve', lo: 18, hi: 24 }, { stat: 'healInc', lo: 14, hi: 20 }, { stat: 'dmgRed', lo: 14, hi: 20, when: 'wounded' },
  ] },
  { id: 'manual_reprisal', name: 'Reprisal', category: 'defensive', slots: WARD, pool: [
    { stat: 'thorns', lo: 14, hi: 22 }, { stat: 'shieldDur', lo: 14, hi: 20 },
    { stat: 'dmgRed', lo: 12, hi: 17, when: 'afterHurt' }, { stat: 'blockMit', lo: 18, hi: 24, when: 'guarding' },
  ] },
  // utility
  { id: 'manual_trader_eye', name: 'Trader’s Eye', category: 'utility', slots: ['helm', 'amulet', 'ring1', 'ring2', 'gloves'], pool: [
    { stat: 'goldFind', lo: 28, hi: 40 }, { stat: 'magicFind', lo: 14, hi: 20 }, { stat: 'xpGain', lo: 14, hi: 20 },
  ] },
  { id: 'manual_cemi_whisper', name: 'Cemí Whisper', category: 'utility', slots: ['helm', 'chest', 'amulet', 'ring1', 'ring2', 'offhand'], pool: [
    { stat: 'cooldownRed', lo: 7, hi: 10 }, { stat: 'offeringGain', lo: 14, hi: 20 }, { stat: 'spiritCostRed', lo: 9, hi: 12 }, { stat: 'shieldDur', lo: 14, hi: 20 },
  ] },
  { id: 'manual_behique_lore', name: 'Behique’s Lore', category: 'utility', slots: ['helm', 'chest', 'gloves', 'boots', 'amulet', 'ring1', 'ring2'], pool: [
    { stat: 'might', lo: 18, hi: 24 }, { stat: 'grace', lo: 18, hi: 24 }, { stat: 'lore', lo: 18, hi: 24 }, { stat: 'resolve', lo: 18, hi: 24 },
  ] },
  // mobility
  { id: 'manual_surf_treading', name: 'Surf-Treading', category: 'mobility', slots: FEET, pool: [
    { stat: 'moveSpeed', lo: 9, hi: 12 }, { stat: 'staminaRegen', lo: 14, hi: 20 }, { stat: 'staminaCostRed', lo: 8, hi: 11 },
  ] },
  { id: 'manual_heron_step', name: 'Heron Step', category: 'mobility', slots: FEET, pool: [
    { stat: 'moveSpeed', lo: 10, hi: 14, when: 'afterDodge' }, { stat: 'dmgRed', lo: 10, hi: 14, when: 'afterDodge' },
    { stat: 'stamina', lo: 24, hi: 34 }, { stat: 'staminaCostRed', lo: 8, hi: 11 },
  ] },
  { id: 'manual_reef_runner', name: 'Reef Runner', category: 'mobility', slots: ['boots', 'legs', 'amulet'], pool: [
    { stat: 'moveSpeed', lo: 10, hi: 14, when: 'afterKill' }, { stat: 'attackSpeed', lo: 8, hi: 12, when: 'afterKill' },
    { stat: 'parryWindow', lo: 9, hi: 13 }, { stat: 'moveSpeed', lo: 9, hi: 12, when: 'sailing' },
  ] },
  // resource
  { id: 'manual_spirit_well', name: 'Spirit Well', category: 'resource', slots: ['helm', 'amulet', 'ring1', 'ring2', 'gloves'], pool: [
    { stat: 'spirit', lo: 18, hi: 26 }, { stat: 'spiritOnKill', lo: 8, hi: 12 }, { stat: 'spiritCostRed', lo: 8, hi: 11 },
  ] },
  { id: 'manual_cassava_gourd', name: 'Cassava Gourd', category: 'resource', slots: ['chest', 'legs', 'boots', 'gloves'], pool: [
    { stat: 'stamina', lo: 24, hi: 34 }, { stat: 'staminaOnKill', lo: 8, hi: 12 }, { stat: 'staminaRegen', lo: 14, hi: 20 }, { stat: 'staminaCostRed', lo: 8, hi: 11 },
  ] },
  { id: 'manual_life_draught', name: 'Life-Draught', category: 'resource', slots: ['chest', 'helm', 'amulet', 'ring1', 'ring2'], pool: [
    { stat: 'lifeOnKill', lo: 8, hi: 12 }, { stat: 'lifeOnHit', lo: 6, hi: 9 }, { stat: 'healInc', lo: 14, hi: 20 },
  ] },
]

// Cost of masterwork rank n (1..12): MW_COST[n - 1]. Ranks 1-4 take coral, 5-8 guanín, 9-12 sunstone; ranks 4, 8 and 12 (the
// ones that boost an affix) also take tidestones.
const mats = (id: MaterialId, n: number, tidestone = 0): Partial<Record<MaterialId, number>> => ({ [id]: n, ...(tidestone ? { tidestone } : {}) })
export const MW_COST: readonly { gold: number; mats: Partial<Record<MaterialId, number>> }[] = [
  { gold: 150, mats: mats('mw_coral', 2) },
  { gold: 210, mats: mats('mw_coral', 3) },
  { gold: 300, mats: mats('mw_coral', 4) },
  { gold: 420, mats: mats('mw_coral', 5, 5) },
  { gold: 600, mats: mats('mw_guanin', 3) },
  { gold: 850, mats: mats('mw_guanin', 4) },
  { gold: 1200, mats: mats('mw_guanin', 5) },
  { gold: 1650, mats: mats('mw_guanin', 6, 10) },
  { gold: 2300, mats: mats('mw_sunstone', 4) },
  { gold: 3200, mats: mats('mw_sunstone', 5) },
  { gold: 4400, mats: mats('mw_sunstone', 6) },
  { gold: 6000, mats: mats('mw_sunstone', 8, 20) },
]
