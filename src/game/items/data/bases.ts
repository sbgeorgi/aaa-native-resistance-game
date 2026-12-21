// 0.19 base items. NEW_BASES joins the 34 bases of data.ts; BASE_PATCH gives those 34 their family, tier, weight and armour.
// Grid: every family has tiers 1..5. A cell not held by a 0.17 base (BASE_PATCH) has the id `${family}_${tier}`, e.g. helm_plate_3.
// Jewellery is not a grid: 10 amulets and 12 rings with their own ids.
import type { ArmorWeight, BaseDef, BaseFamilyDef, BaseId, CondId, Slot, StatKey, StatMod } from '../types'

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
// ---------- the 113 new bases ----------
// A grid row lists, per family: the implicit stat with its tier-1 value (grown by IMPLICIT_MULT), the reqLevels of the 0.17 bases that hold
// a cell (0 = free cell), the names of the free cells ('' = held) and the `extra` line of tiers 3..5 (null = none).
const IMPLICIT_MULT: readonly number[] = [1, 1.35, 1.75, 2.2, 2.7]
const FLAT_IMPLICIT: ReadonlySet<StatKey> = new Set<StatKey>(['spirit', 'stamina', 'thorns', 'lifeOnHit', 'might', 'grace', 'lore', 'resolve', 'armor', 'lifeOnKill', 'spiritOnKill', 'staminaOnKill'])
const grown = (stat: StatKey, v: number, tier: number) => {
  const x = v * IMPLICIT_MULT[tier - 1]
  return FLAT_IMPLICIT.has(stat) ? Math.round(x) : Math.round(x * 10) / 10
}
const mod = (stat: StatKey, value: number, when?: CondId): StatMod => (when ? { stat, value, when } : { stat, value })
type Extras = readonly [StatMod | null, StatMod | null, StatMod | null]
const FAMILY: Readonly<Record<string, BaseFamilyDef>> = Object.fromEntries(BASE_FAMILIES.map((f) => [f.id, f]))

interface Row {
  fam: string
  icon: string | readonly string[]  // one icon, or one per tier
  held: readonly number[]           // reqLevel of the 0.17 base in each tier, 0 when the cell is free
  names: readonly string[]          // name of each free cell
  x: Extras
  school?: number                   // weapons: catalog weapon index, the implicit is its weapon power
  stat?: StatKey                    // armour: implicit stat and its tier-1 value
  v?: number
}
const ROWS: readonly Row[] = [
  { fam: 'w_tidecall', school: 0, icon: 'WandSparkles', held: [3, 0, 0, 0, 0], names: ['', 'Driftwood Tidecall', 'Coral-headed Tidecall', 'Shell-bound Tidecall', 'Healer’s Tidecall'], x: [mod('skillDmg', 8), mod('cooldownRed', 5), mod('skillDmg', 14, 'afterSkill')] },
  { fam: 'w_macana', school: 1, icon: 'Hammer', held: [1, 0, 0, 0, 0], names: ['', 'Ironwood Macana', 'Obsidian-edged Macana', 'Guanín-banded Macana', 'Cacique’s Macana'], x: [mod('poiseDmg', 10), mod('dmgInc', 6, 'vsStaggered'), mod('dmgInc', 10, 'vsElite')] },
  { fam: 'w_azagaya', school: 2, icon: 'Slash', held: [1, 0, 0, 0, 0], names: ['', 'Barbed Azagaya', 'Flint-tipped Azagaya', 'Sea-hardened Azagaya', 'Shell-bound Azagaya'], x: [mod('critChance', 3), mod('dmgInc', 8, 'vsBeast'), mod('critChance', 4, 'rear')] },
  { fam: 'w_guayacan', school: 3, icon: 'Crosshair', held: [6, 0, 0, 0, 0], names: ['', 'Cord-strung Guayacán Bow', 'Ceiba Longbow', 'Horn-tipped Longbow', 'Isle War Bow'], x: [mod('dmgInc', 6, 'far'), mod('critDamage', 10), mod('dmgInc', 12, 'vsHealthy')] },
  { fam: 'w_pedernal', school: 4, icon: 'Feather', held: [9, 0, 0, 0, 0], names: ['', 'Fine Pedernal', 'Blue-flint Pedernal', 'Whisper Pedernal', 'Dawn-edge Pedernal'], x: [mod('attackSpeed', 4), mod('critChance', 3), mod('critDamage', 14, 'rear')] },
  { fam: 'w_atlatl', school: 5, icon: 'Sun', held: [14, 0, 0, 0, 0], names: ['', 'Sunbaked Atlatl', 'Sunburst Atlatl', 'Guanín-gilded Atlatl', 'Solar Shell Atlatl'], x: [mod('skillDmg', 6), mod('dmgInc', 8, 'far'), mod('dmgInc', 12, 'vsBoss')] },
  { fam: 'w_toledo', school: 6, icon: 'Sword', held: [18, 0, 0, 0, 0], names: ['', 'Seasoned Toledo Sabre', 'Etched Toledo Sabre', 'Captain’s Toledo Sabre', 'Royal Toledo Sabre'], x: [mod('riposteDmg', 10), mod('critChance', 3), mod('dmgInc', 10, 'afterParry')] },

  { fam: 'off_shield', icon: 'Shield', stat: 'dmgRed', v: 4, held: [1, 12, 0, 0, 0], names: ['', '', 'Steel Rondache', 'Ceiba-heart Bulwark', 'Cacique’s Aegis'], x: [mod('blockMit', 8), mod('thorns', 6), mod('dmgRed', 6, 'guarding')] },
  { fam: 'off_buckler', icon: 'ShieldHalf', stat: 'attackSpeed', v: 4, held: [4, 0, 0, 0, 0], names: ['', 'Hutia-hide Buckler', 'Reed-woven Buckler', 'Sea-turtle Buckler', 'Stormhide Buckler'], x: [mod('parryWindow', 8), mod('staminaRegen', 6, 'afterDodge'), mod('dmgInc', 10, 'afterParry')] },
  { fam: 'off_totem', icon: 'Shield', stat: 'spirit', v: 6, held: [0, 20, 0, 0, 0], names: ['Clay Totem', '', 'Carved Keepsake Totem', 'Guanín-eyed Totem', 'Ancestral Keepsake Totem'], x: [mod('skillDmg', 6), mod('cooldownRed', 5), mod('offeringGain', 12)] },
  { fam: 'helm_cloth', icon: ['HardHat', 'HardHat', 'Crown', 'Crown', 'Crown'], stat: 'spirit', v: 6, held: [1, 0, 26, 0, 0], names: ['', 'Woven Headband', '', 'Healer’s Headdress', 'Feathered Cacique Crown'], x: [null, mod('lore', 6), mod('cooldownRed', 6)] },
  { fam: 'helm_hide', icon: 'HardHat', stat: 'lifeInc', v: 4, held: [6, 0, 0, 0, 0], names: ['', 'Cured Hide Hood', 'Hutia-fur Cowl', 'Jaguar-hide Cowl', 'Manatee-hide Cowl'], x: [mod('grace', 3), mod('critChance', 3), mod('critChance', 5, 'vsHealthy')] },
  { fam: 'helm_plate', icon: 'HardHat', stat: 'dmgRed', v: 2.2, held: [0, 14, 0, 0, 0], names: ['Beaten Copper Cap', '', 'Steel Morion', 'Conquistador Helm', 'Toledo Great Helm'], x: [mod('armorInc', 6), mod('thorns', 5), mod('lifeInc', 6)] },
  { fam: 'chest_cloth', icon: 'Shirt', stat: 'skillDmg', v: 6, held: [0, 0, 0, 0, 0], names: ['Cotton Tunic', 'Dyed Cotton Tunic', 'Feather-hem Tunic', 'Healer’s Robe', 'Shell Vestment'], x: [mod('spirit', 10), mod('healInc', 8), mod('cooldownRed', 6)] },
  { fam: 'chest_hide', icon: 'Shirt', stat: 'stamina', v: 6, held: [1, 18, 0, 0, 0], names: ['', '', 'Tanned Hide Vest', 'Jaguar-hide Vest', 'Manatee-hide Hauberk'], x: [mod('staminaRegen', 6), mod('moveSpeed', 4), mod('dmgRed', 6, 'afterDodge')] },
  { fam: 'chest_plate', icon: 'Shirt', stat: 'lifeInc', v: 8, held: [10, 0, 28, 0, 0], names: ['', 'Copper Breastplate', '', 'Conquistador Cuirass', 'Toledo Steel Cuirass'], x: [null, mod('armorInc', 8), mod('dmgRed', 5, 'wounded')] },
  { fam: 'gloves_cloth', icon: 'Hand', stat: 'spiritCostRed', v: 2.9, held: [1, 0, 24, 0, 0], names: ['', 'Cotton Mitts', '', 'Healer’s Gloves', 'Shell-thread Gloves'], x: [null, mod('skillDmg', 8, 'afterSkill'), mod('cooldownRed', 6)] },
  { fam: 'gloves_hide', icon: 'Hand', stat: 'attackSpeed', v: 4, held: [8, 0, 0, 0, 0], names: ['', 'Cured Hide Gloves', 'Hutia-hide Grips', 'Jaguar Grips', 'Stormhide Grips'], x: [mod('critChance', 2), mod('attackSpeed', 4, 'afterKill'), mod('dmgInc', 8, 'near')] },
  { fam: 'gloves_plate', icon: 'Hand', stat: 'dmgInc', v: 3, held: [0, 16, 0, 0, 0], names: ['Copper Vambraces', '', 'Steel Gauntlets', 'Conquistador Gauntlets', 'Toledo Steel Gauntlets'], x: [mod('poiseDmg', 8), mod('thorns', 5), mod('dmgInc', 8, 'vsStaggered')] },
  { fam: 'legs_cloth', icon: 'Columns2', stat: 'cooldownRed', v: 4, held: [0, 0, 0, 0, 0], names: ['Cotton Nagua', 'Dyed Nagua', 'Feather-hem Nagua', 'Healer’s Leggings', 'Shell Waistcloth'], x: [mod('spirit', 8), mod('healInc', 6), mod('skillDmg', 8, 'afterSkill')] },
  { fam: 'legs_hide', icon: 'Columns2', stat: 'moveSpeed', v: 3, held: [0, 0, 0, 0, 0], names: ['Hide Chaps', 'Cured Hide Leggings', 'Hutia-fur Leggings', 'Jaguar-hide Leggings', 'Stormhide Leggings'], x: [mod('staminaRegen', 5), mod('critChance', 3, 'afterDodge'), mod('moveSpeed', 5, 'afterKill')] },
  { fam: 'legs_plate', icon: 'Columns2', stat: 'lifeInc', v: 6, held: [0, 0, 0, 0, 0], names: ['Copper Greaves', 'Steel Greaves', 'Conquistador Cuisses', 'Toledo Steel Cuisses', 'Cacique’s Greaves'], x: [mod('armorInc', 6), mod('dmgRed', 4), mod('thorns', 8)] },
  { fam: 'boots_cloth', icon: 'Footprints', stat: 'moveSpeed', v: 4, held: [1, 0, 0, 0, 0], names: ['', 'Cotton Slippers', 'Feather-sole Slippers', 'Healer’s Sandals', 'Shell-thread Sandals'], x: [mod('spirit', 6), mod('cooldownRed', 4), mod('moveSpeed', 5, 'afterSkill')] },
  { fam: 'boots_hide', icon: 'Footprints', stat: 'staminaRegen', v: 4.6, held: [9, 17, 30, 0, 0], names: ['', '', '', 'Jaguar-hide Boots', 'Stormhide Boots'], x: [null, mod('moveSpeed', 5, 'afterKill'), mod('dmgRed', 6, 'afterDodge')] },
  { fam: 'boots_plate', icon: 'Footprints', stat: 'thorns', v: 3, held: [0, 0, 0, 0, 0], names: ['Copper Sabatons', 'Steel Sabatons', 'Conquistador Boots', 'Toledo Steel Sabatons', 'Cacique’s Sabatons'], x: [mod('armor', 10), mod('dmgRed', 3), mod('armorInc', 8)] },
]

const gridBases = (): BaseDef[] => {
  const out: BaseDef[] = []
  for (const r of ROWS) {
    const fam = FAMILY[r.fam]
    let last = 0
    for (let tier = 1; tier <= 5; tier++) {
      if (r.held[tier - 1]) { last = r.held[tier - 1]; continue }
      const reqLevel = Math.max(TIER_REQ[tier - 1], last)
      last = reqLevel
      const extra = tier >= 3 ? r.x[tier - 3] : null
      const b: BaseDef = {
        id: `${r.fam}_${tier}`,
        slot: fam.slot, name: r.names[tier - 1], reqLevel, family: r.fam, tier,
        icon: typeof r.icon === 'string' ? r.icon : r.icon[tier - 1],
        ...(r.school !== undefined
          ? { implicit: { kind: 'weaponPower' as const, weaponIndex: r.school }, weaponSchool: r.school }
          : { implicit: { kind: 'stat' as const, stat: r.stat as StatKey, value: grown(r.stat as StatKey, r.v as number, tier) } }),
        ...(fam.weight ? { weight: fam.weight, armor: tierArmor(fam.slot, fam.weight, tier) } : {}),
        ...(extra ? { extra: [extra] } : {}),
      }
      out.push(b)
    }
  }
  return out
}

// Jewellery: amulets and rings, each with its own implicit; tiers follow the level they need.
const J = (id: string, slot: Slot, name: string, reqLevel: number, icon: string, tier: number, stat: StatKey, value: number, extra?: StatMod): BaseDef => ({
  id, slot, name, reqLevel, icon, tier, family: slot === 'amulet' ? 'amulet' : 'ring', implicit: { kind: 'stat', stat, value }, ...(extra ? { extra: [extra] } : {}),
})
const JEWELLERY: readonly BaseDef[] = [
  J('a_feather', 'amulet', 'Feather Amulet', 5, 'Feather', 1, 'grace', 3),
  J('a_guanin_disc', 'amulet', 'Guanín Disc Amulet', 14, 'Gem', 2, 'offeringGain', 8),
  J('a_jaguar_fang', 'amulet', 'Jaguar Fang Amulet', 18, 'Gem', 2, 'lifeOnKill', 4),
  J('a_cemi', 'amulet', 'Shell Amulet', 26, 'Gem', 3, 'lore', 9, mod('cooldownRed', 4)),
  J('a_sunstone', 'amulet', 'Sunstone Amulet', 32, 'Sun', 3, 'skillDmg', 12, mod('critDamage', 10)),
  J('a_storm_eye', 'amulet', 'Storm-eye Amulet', 40, 'Sun', 4, 'cooldownRed', 8, mod('stormGain', 10)),
  J('a_ancestor', 'amulet', 'Ancestor Amulet', 52, 'Crown', 5, 'healInc', 15, mod('resolve', 8)),
  J('r_shell', 'ring1', 'Shell Ring', 3, 'CircleDot', 1, 'spiritOnKill', 2),
  J('r_bone', 'ring1', 'Bone Ring', 6, 'CircleDot', 1, 'staminaOnKill', 3),
  J('r_obsidian', 'ring1', 'Obsidian Ring', 14, 'CircleDot', 2, 'poiseDmg', 10),
  J('r_pearl', 'ring1', 'Pearl Ring', 18, 'CircleDot', 2, 'shieldDur', 10),
  J('r_guanin', 'ring1', 'Guanín Ring', 26, 'CircleDot', 3, 'might', 8, mod('critChance', 3)),
  J('r_serpent', 'ring1', 'Serpent Ring', 32, 'CircleDot', 3, 'thorns', 10, mod('dmgInc', 6, 'vsBeast')),
  J('r_sun', 'ring1', 'Sun Ring', 42, 'CircleDot', 4, 'dmgInc', 8, mod('skillDmg', 8, 'afterSkill')),
  J('r_ancestor', 'ring1', 'Ancestor Ring', 54, 'CircleDot', 5, 'resolve', 10, mod('lifeOnKill', 6)),
]
export const NEW_BASES: readonly BaseDef[] = [...gridBases(), ...JEWELLERY]
