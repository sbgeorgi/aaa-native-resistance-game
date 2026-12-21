// 0.19 uniques and sets, added to the 14 uniques and 4 sets of data.ts. They use conditional mods and procs, not bespoke hooks.
// Effect sentences are generated from mods and procs (labels.ts); `text` is flavour only.
import type { CondId, Proc, SetDef, Slot, StatKey, UniqueDef, UniqueMod } from '../types'

export const NEW_UNIQUES: readonly UniqueDef[] = [
  // ---------- weapons: school 0 Tidecall Staff ----------
  { id: 'reefcaller_staff', name: 'Reefcaller', baseId: 'w_tidecall_3',
    mods: [{ stat: 'lore', value: 18 }, { stat: 'skillDmg', value: 30 }, { stat: 'cooldownRed', value: 12 }],
    procs: [{ on: 'skill', effect: 'nova', value: 50, cooldown: 3 }], text: 'The coral sings back every call.' },
  { id: 'hurakan_spindle', name: 'Hurakán’s Spindle', baseId: 'w_tidecall_5',
    mods: [{ stat: 'lore', value: 26 }, { stat: 'stormGain', value: 40 }, { stat: 'skillDmg', value: 45, when: 'stormReady' }],
    procs: [{ on: 'storm', effect: 'nova', value: 75 }, { on: 'storm', effect: 'fury', value: 20 }] },
  // ---------- school 1 Macana ----------
  { id: 'jawbreaker_macana', name: 'Jawbreaker', baseId: 'w_macana_2',
    mods: [{ stat: 'might', value: 10 }, { stat: 'poiseDmg', value: 30 }, { stat: 'dmgInc', value: 35, when: 'vsStaggered' }],
    procs: [{ on: 'stagger', effect: 'nova', value: 40, cooldown: 3 }] },
  { id: 'ceiba_heartmaul', name: 'Ceiba Heartmaul', baseId: 'w_macana_4',
    mods: [{ stat: 'might', value: 22 }, { stat: 'poiseDmg', value: 30 }, { stat: 'dmgInc', value: 40, when: 'fullStamina' }],
    procs: [{ on: 'heavy', effect: 'stun', value: 0.9, cooldown: 9 }] },
  // ---------- school 2 Azagaya ----------
  { id: 'hutia_fang_azagaya', name: 'Hutia-Fang', baseId: 'w_azagaya_3',
    mods: [{ stat: 'grace', value: 12 }, { stat: 'dmgInc', value: 45, when: 'vsBeast' }, { stat: 'critChance', value: 8, when: 'vsBeast' }],
    procs: [{ on: 'kill', effect: 'haste', value: 12, cooldown: 4 }] },
  { id: 'wavepiercer_azagaya', name: 'Wavepiercer', baseId: 'w_azagaya_5',
    mods: [{ stat: 'grace', value: 26 }, { stat: 'dmgInc', value: 50, when: 'far' }, { stat: 'critChance', value: 10, when: 'far' }],
    procs: [{ on: 'crit', effect: 'chain', value: 45, chance: 0.35 }] },
  // ---------- school 3 Guayacán Bow ----------
  { id: 'windstring_bow', name: 'Guarocuya’s Windstring', baseId: 'w_guayacan_4',
    mods: [{ stat: 'grace', value: 18 }, { stat: 'attackSpeed', value: 10 }, { stat: 'dmgInc', value: 40, when: 'far' }],
    procs: [{ on: 'crit', effect: 'focus', value: 12, cooldown: 3 }] },
  // ---------- school 4 Pedernal ----------
  { id: 'obsidian_veilblade', name: 'Obsidian Veilblade', baseId: 'w_pedernal_2',
    mods: [{ stat: 'grace', value: 10 }, { stat: 'dmgInc', value: 40, when: 'rear' }, { stat: 'critChance', value: 9, when: 'rear' }],
    procs: [{ on: 'crit', effect: 'stamina', value: 6, chance: 0.4 }] },
  { id: 'areito_sting', name: 'Sting of the Areíto', baseId: 'w_pedernal_4',
    mods: [{ stat: 'grace', value: 20 }, { stat: 'riposteDmg', value: 40 }, { stat: 'critChance', value: 9, when: 'afterParry' }],
    procs: [{ on: 'riposte', effect: 'fury', value: 22 }] },
  // ---------- school 5 Sunfire Atlatl ----------
  { id: 'sunthrower_atlatl', name: 'Sunthrower', baseId: 'w_atlatl_3',
    mods: [{ stat: 'lore', value: 16 }, { stat: 'skillDmg', value: 20 }, { stat: 'dmgInc', value: 40, when: 'far' }],
    procs: [{ on: 'crit', effect: 'nova', value: 45, chance: 0.25, cooldown: 2 }] },
  { id: 'noonday_serpent', name: 'Noonday Serpent', baseId: 'w_atlatl_5',
    mods: [{ stat: 'lore', value: 26 }, { stat: 'dmgInc', value: 55, when: 'vsBoss' }, { stat: 'critDamage', value: 45, when: 'vsBoss' }],
    procs: [{ on: 'eliteKill', effect: 'heal', value: 5 }, { on: 'eliteKill', effect: 'spirit', value: 15 }] },
  // ---------- school 6 Toledo Sabre ----------
  { id: 'hidalgos_bane', name: 'Hidalgo’s Bane', baseId: 'w_toledo_2',
    mods: [{ stat: 'might', value: 10 }, { stat: 'dmgInc', value: 45, when: 'vsInvader' }, { stat: 'critChance', value: 8, when: 'vsInvader' }],
    procs: [{ on: 'kill', effect: 'gold', value: 10, chance: 0.5 }] },
  { id: 'last_word_sabre', name: 'Sabre of the Last Word', baseId: 'w_toledo_4',
    mods: [{ stat: 'might', value: 18 }, { stat: 'parryWindow', value: 14 }, { stat: 'dmgInc', value: 40, when: 'afterParry' }],
    procs: [{ on: 'riposte', effect: 'nova', value: 60, cooldown: 3 }] },

  // ---------- off-hands ----------
  { id: 'thornback_aegis', name: 'Thornback Aegis', baseId: 'off_shield_3',
    mods: [{ stat: 'thorns', value: 45 }, { stat: 'blockMit', value: 22 }, { stat: 'armorInc', value: 20 }],
    procs: [{ on: 'hurt', effect: 'nova', value: 50, cooldown: 3 }] },
  { id: 'bulwark_cemi', name: 'Keepsake of the Last Bulwark', baseId: 'off_shield_5',
    mods: [{ stat: 'resolve', value: 20 }, { stat: 'blockMit', value: 28 }, { stat: 'dmgRed', value: 12, when: 'guarding' }],
    procs: [{ on: 'block', effect: 'ward', value: 18, cooldown: 3 }] },
  { id: 'waspsting_buckler', name: 'Wasp-Sting Buckler', baseId: 'off_buckler_3',
    mods: [{ stat: 'grace', value: 14 }, { stat: 'parryWindow', value: 18 }, { stat: 'critChance', value: 10, when: 'afterParry' }],
    procs: [{ on: 'parry', effect: 'haste', value: 14, cooldown: 2 }] },
  { id: 'whispering_zemi', name: 'Whispering Keepsake', baseId: 'off_totem_4',
    mods: [{ stat: 'lore', value: 18 }, { stat: 'cooldownRed', value: 15 }, { stat: 'spirit', value: 24 }],
    procs: [{ on: 'skill', effect: 'shield', value: 2, cooldown: 12 }] },

  // ---------- helms ----------
  { id: 'jaguar_skull_mask', name: 'Jaguar-Skull Mask', baseId: 'helm_hide_3',
    mods: [{ stat: 'lifeOnKill', value: 10 }, { stat: 'dmgInc', value: 35, when: 'vsBeast' }, { stat: 'critDamage', value: 30, when: 'vsBeast' }],
    text: 'The beasts of the cordillera know that face.' },
  { id: 'rite_keepers_crown', name: 'Rite-Keeper’s Crown', baseId: 'helm_cloth_4',
    mods: [{ stat: 'lore', value: 20 }, { stat: 'offeringGain', value: 40 }, { stat: 'spirit', value: 20 }],
    procs: [{ on: 'kill', effect: 'offering', value: 8 }] },
  { id: 'conquistador_morion', name: 'Conquistador’s Morion', baseId: 'helm_plate_4',
    mods: [{ stat: 'armor', value: 60 }, { stat: 'armorInc', value: 20 }, { stat: 'poiseDmg', value: 25 }],
    procs: [{ on: 'hurt', effect: 'ward', value: 15, cooldown: 8 }] },

  // ---------- chests ----------
  { id: 'last_breath_cuirass', name: 'Last Breath Cuirass', baseId: 'chest_plate_4',
    mods: [{ stat: 'lifeInc', value: 20 }, { stat: 'armorInc', value: 30, when: 'wounded' }, { stat: 'dmgRed', value: 14, when: 'wounded' }],
    procs: [{ on: 'lowLife', effect: 'heal', value: 6, cooldown: 30 }, { on: 'lowLife', effect: 'shield', value: 3, cooldown: 30 }] },
  { id: 'ceiba_shade_coat', name: 'Shade of the Ceiba', baseId: 'chest_hide_4',
    mods: [{ stat: 'grace', value: 20 }, { stat: 'staminaRegen', value: 25 }, { stat: 'dmgRed', value: 10, when: 'afterDodge' }],
    procs: [{ on: 'dodge', effect: 'haste', value: 15, cooldown: 3 }] },
  { id: 'behique_mending_robe', name: 'Healer’s Mending Robe', baseId: 'chest_cloth_5',
    mods: [{ stat: 'resolve', value: 22 }, { stat: 'healInc', value: 30 }, { stat: 'lifeOnKill', value: 14 }],
    procs: [{ on: 'kill', effect: 'heal', value: 2, chance: 0.5 }] },

  // ---------- gloves ----------
  { id: 'snakehandler_grips', name: 'Snake-Handler’s Grips', baseId: 'gloves_hide_3',
    mods: [{ stat: 'critChance', value: 10 }, { stat: 'critDamage', value: 35 }, { stat: 'attackSpeed', value: 10 }],
    procs: [{ on: 'crit', effect: 'chain', value: 40, chance: 0.3 }] },
  { id: 'tidebreaker_fists', name: 'Fists of the Tidebreaker', baseId: 'gloves_plate_4',
    mods: [{ stat: 'might', value: 20 }, { stat: 'poiseDmg', value: 40 }, { stat: 'dmgInc', value: 30, when: 'vsStaggered' }],
    procs: [{ on: 'stagger', effect: 'fury', value: 20 }] },
  { id: 'tide_scribe_gloves', name: 'Tide Scribe’s Gloves', baseId: 'gloves_cloth_5',
    mods: [{ stat: 'cooldownRed', value: 18 }, { stat: 'spiritCostRed', value: 15 }, { stat: 'skillDmg', value: 20 }],
    procs: [{ on: 'skill', effect: 'focus', value: 15, cooldown: 4 }] },

  // ---------- legs ----------
  { id: 'reed_dancer_leggings', name: 'Reed-Dancer Leggings', baseId: 'legs_hide_2',
    mods: [{ stat: 'staminaRegen', value: 25 }, { stat: 'staminaCostRed', value: 12 }, { stat: 'dmgRed', value: 8, when: 'afterDodge' }],
    procs: [{ on: 'dodge', effect: 'stamina', value: 6, cooldown: 2 }] },
  { id: 'immovable_greaves', name: 'Greaves of the Immovable', baseId: 'legs_plate_3',
    mods: [{ stat: 'thorns', value: 45 }, { stat: 'armorInc', value: 25 }, { stat: 'dmgRed', value: 10, when: 'guarding' }] },
  { id: 'rising_tide_wraps', name: 'Wraps of the Rising Tide', baseId: 'legs_cloth_4',
    mods: [{ stat: 'stamina', value: 40 }, { stat: 'staminaRegen', value: 20 }, { stat: 'dmgInc', value: 30, when: 'fullStamina' }] },
  { id: 'last_stand_chausses', name: 'Last-Stand Chausses', baseId: 'legs_plate_5',
    mods: [{ stat: 'lifeOnHit', value: 8 }, { stat: 'dmgInc', value: 45, when: 'wounded' }, { stat: 'dmgRed', value: 12, when: 'wounded' }],
    procs: [{ on: 'lowLife', effect: 'fury', value: 28, cooldown: 20 }] },

  // ---------- boots ----------
  { id: 'wavewalker_boots', name: 'Wavewalkers', baseId: 'boots_hide_4',
    mods: [{ stat: 'moveSpeed', value: 20 }, { stat: 'staminaCostRed', value: 10 }, { stat: 'dmgRed', value: 6, when: 'afterDodge' }],
    procs: [{ on: 'dodge', effect: 'haste', value: 16, cooldown: 4 }] },
  { id: 'ironfoot_stompers', name: 'Ironfoot Stompers', baseId: 'boots_plate_3',
    mods: [{ stat: 'might', value: 16 }, { stat: 'poiseDmg', value: 30 }, { stat: 'thorns', value: 30 }],
    procs: [{ on: 'hurt', effect: 'stun', value: 0.8, cooldown: 12 }] },
  { id: 'chain_runner_sandals', name: 'Chain-Runner Sandals', baseId: 'boots_cloth_4',
    mods: [{ stat: 'staminaOnKill', value: 6 }, { stat: 'moveSpeed', value: 14, when: 'afterKill' }, { stat: 'attackSpeed', value: 10, when: 'afterKill' }],
    procs: [{ on: 'kill', effect: 'chain', value: 45, chance: 0.5 }] },
  { id: 'stalker_quietstep', name: 'Quietstep of the Stalker', baseId: 'boots_hide_5',
    mods: [{ stat: 'moveSpeed', value: 12 }, { stat: 'dmgInc', value: 40, when: 'rear' }, { stat: 'critChance', value: 8, when: 'rear' }],
    procs: [{ on: 'dodge', effect: 'focus', value: 14, cooldown: 3 }] },

  // ---------- amulets ----------
  { id: 'eye_of_hurakan', name: 'Eye of the Hurakán', baseId: 'a_storm_eye',
    mods: [{ stat: 'stormGain', value: 45 }, { stat: 'lore', value: 20 }, { stat: 'skillDmg', value: 40, when: 'stormReady' }],
    procs: [{ on: 'storm', effect: 'nova', value: 70 }] },
  { id: 'jaguar_fang_talisman', name: 'Jaguar-Fang Talisman', baseId: 'a_jaguar_fang',
    mods: [{ stat: 'lifeOnKill', value: 10 }, { stat: 'dmgInc', value: 35, when: 'vsElite' }, { stat: 'critChance', value: 8, when: 'vsElite' }],
    procs: [{ on: 'eliteKill', effect: 'heal', value: 5 }] },
  { id: 'far_sky_feather', name: 'Feather of the Far Sky', baseId: 'a_feather',
    mods: [{ stat: 'grace', value: 18 }, { stat: 'dmgInc', value: 30, when: 'far' }, { stat: 'dmgInc', value: 25, when: 'rear' }],
    procs: [{ on: 'crit', effect: 'haste', value: 12, cooldown: 3 }] },
  { id: 'guanin_sun_disc', name: 'Guanín Sun-Disc', baseId: 'a_guanin_disc',
    mods: [{ stat: 'goldFind', value: 70 }, { stat: 'magicFind', value: 30 }, { stat: 'xpGain', value: 15 }],
    procs: [{ on: 'kill', effect: 'gold', value: 18, chance: 0.3 }] },
  { id: 'cemi_of_whispers', name: 'Shell of Whispers', baseId: 'a_cemi',
    mods: [{ stat: 'offeringGain', value: 50 }, { stat: 'lore', value: 20 }, { stat: 'spirit', value: 20 }],
    procs: [{ on: 'hit', effect: 'offering', value: 6, cooldown: 2 }] },

  // ---------- rings ----------
  { id: 'slipknot_ring', name: 'Ring of the Slipped Knot', baseId: 'r_serpent',
    mods: [{ stat: 'grace', value: 14 }, { stat: 'staminaRegen', value: 20 }, { stat: 'critChance', value: 8, when: 'afterDodge' }],
    procs: [{ on: 'dodge', effect: 'stamina', value: 10, cooldown: 2 }] },
  { id: 'unbroken_ring', name: 'Unbroken Ring', baseId: 'r_obsidian',
    mods: [{ stat: 'lifeOnHit', value: 8 }, { stat: 'dmgInc', value: 35, when: 'healthy' }, { stat: 'critChance', value: 6, when: 'healthy' }] },
  { id: 'tidepool_pearl_ring', name: 'Tidepool Pearl', baseId: 'r_pearl',
    mods: [{ stat: 'spirit', value: 20 }, { stat: 'spiritOnKill', value: 5 }, { stat: 'staminaOnKill', value: 5 }],
    procs: [{ on: 'kill', effect: 'storm', value: 3, chance: 0.25 }] },
  { id: 'ancestor_bones_ring', name: 'Ring of Ancestor Bones', baseId: 'r_bone',
    mods: [{ stat: 'might', value: 20 }, { stat: 'resolve', value: 20 }, { stat: 'dmgInc', value: 25, when: 'afterKill' }] },
]

export const NEW_SETS: readonly SetDef[] = [
  // plate bruiser: might, armour, thorns, poise
  { id: 'cacique_bulwark', name: 'Cacique’s Bulwark',
    allowedBases: ['w_macana_3', 'off_shield_4', 'helm_plate_3', 'chest_plate_5', 'legs_plate_4'],
    twoPiece: [{ stat: 'armorInc', value: 20 }],
    threePiece: [{ stat: 'might', value: 20 }, { stat: 'thorns', value: 30 }],
    fivePiece: [{ stat: 'poiseDmg', value: 30 }, { stat: 'dmgRed', value: 8 }, { stat: 'armorInc', value: 15 }],
    capstone: [{ on: 'hurt', effect: 'nova', value: 60, cooldown: 4 }, { on: 'stagger', effect: 'ward', value: 15, cooldown: 3 }] },
  // hide duelist: grace, crit, parry and riposte, dodge
  { id: 'areito_duelist', name: 'Areíto Duelist',
    allowedBases: ['w_pedernal_3', 'off_buckler_4', 'helm_hide_4', 'chest_hide_3', 'legs_hide_4'],
    twoPiece: [{ stat: 'critChance', value: 8 }],
    threePiece: [{ stat: 'parryWindow', value: 18 }, { stat: 'riposteDmg', value: 25 }],
    fivePiece: [{ stat: 'dmgInc', value: 30, when: 'afterParry' }, { stat: 'dmgRed', value: 8, when: 'afterDodge' }, { stat: 'critDamage', value: 35 }],
    capstone: [{ on: 'parry', effect: 'fury', value: 25 }, { on: 'dodge', effect: 'haste', value: 18, cooldown: 3 }] },
  // cloth behique caster: lore, skill damage, cooldowns, spirit
  { id: 'behique_vigil', name: 'Healer’s Vigil',
    allowedBases: ['w_tidecall_4', 'off_totem_3', 'helm_cloth_5', 'chest_cloth_4', 'gloves_cloth_4'],
    twoPiece: [{ stat: 'skillDmg', value: 20 }],
    threePiece: [{ stat: 'lore', value: 18 }, { stat: 'cooldownRed', value: 10 }],
    fivePiece: [{ stat: 'skillDmg', value: 25 }, { stat: 'spirit', value: 25 }, { stat: 'spiritCostRed', value: 12 }],
    capstone: [{ on: 'skill', effect: 'nova', value: 70, cooldown: 2 }, { on: 'skill', effect: 'spirit', value: 8, cooldown: 3 }] },
  // storm caller: storm gain and the storm event
  { id: 'hurakan_choir', name: 'Hurakán’s Choir',
    allowedBases: ['a_sunstone', 'r_sun', 'legs_cloth_5', 'boots_cloth_5', 'chest_cloth_3'],
    twoPiece: [{ stat: 'stormGain', value: 25 }],
    threePiece: [{ stat: 'skillDmg', value: 35, when: 'stormReady' }, { stat: 'lore', value: 12 }],
    fivePiece: [{ stat: 'stormGain', value: 35 }, { stat: 'skillDmg', value: 40, when: 'stormReady' }, { stat: 'moveSpeed', value: 10 }],
    capstone: [{ on: 'storm', effect: 'nova', value: 75 }, { on: 'storm', effect: 'shield', value: 3, cooldown: 10 }] },
  // hunter: far, rear and beast attacks with the azagaya
  { id: 'guaraguao_hunt', name: 'Guaraguao Hunt',
    allowedBases: ['w_azagaya_4', 'helm_hide_5', 'gloves_hide_5', 'b_surf', 'r_shell'],
    twoPiece: [{ stat: 'dmgInc', value: 25, when: 'vsBeast' }],
    threePiece: [{ stat: 'dmgInc', value: 30, when: 'far' }, { stat: 'critChance', value: 8, when: 'rear' }],
    fivePiece: [{ stat: 'critDamage', value: 40 }, { stat: 'attackSpeed', value: 10 }, { stat: 'dmgInc', value: 25, when: 'rear' }],
    capstone: [{ on: 'crit', effect: 'chain', value: 50, chance: 0.4 }, { on: 'kill', effect: 'focus', value: 15 }] },
  // warden and healer: resolve, healing, shield, life on kill
  { id: 'ancestor_keeping', name: 'Ancestor’s Keeping',
    allowedBases: ['a_ancestor', 'r_ancestor', 'off_totem_5', 'legs_hide_5', 'gloves_hide_4'],
    twoPiece: [{ stat: 'resolve', value: 15 }],
    threePiece: [{ stat: 'healInc', value: 25 }, { stat: 'lifeOnKill', value: 8 }],
    fivePiece: [{ stat: 'shieldDur', value: 30 }, { stat: 'lifeInc', value: 15 }, { stat: 'dmgRed', value: 8, when: 'shielded' }],
    capstone: [{ on: 'hurt', effect: 'shield', value: 3, cooldown: 12 }, { on: 'kill', effect: 'heal', value: 2, chance: 0.5 }] },
]

// ---------- 0.24 wave 3 (spec 7.1): every plain 0.19 unique gets one rule by its slot; every unique's mods get a range ----------
// Items store only the unique's id, so a copy a player already owns gains the rule in place, and a copy without uRolls reads the centre of
// each range: exactly its old number.
const SLOT_RULE: Partial<Record<Slot, Proc>> = {
  offhand: { on: 'block', effect: 'ward', value: 8, cooldown: 6 },
  helm: { on: 'skill', effect: 'spirit', value: 5, cooldown: 3 },
  chest: { on: 'lowLife', effect: 'heal', value: 20, cooldown: 60 },
  gloves: { on: 'crit', effect: 'fury', value: 6, cooldown: 6 },
  legs: { on: 'hurt', effect: 'ward', value: 6, cooldown: 8 },
  boots: { on: 'dodge', effect: 'haste', value: 8, cooldown: 4 },
  amulet: { on: 'eliteKill', effect: 'offering', value: 3 },
  ring1: { on: 'kill', effect: 'storm', value: 2, cooldown: 1 },
}
export const ranged = (u: UniqueDef): UniqueDef =>
  ({ ...u, mods: u.mods.map((m) => (m.lo !== undefined ? m : { ...m, lo: m.value * 0.8, hi: m.value * 1.2 })) })
export function withRule(u: UniqueDef, slot: Slot): UniqueDef {
  const r = ranged(u)
  if (slot === 'weapon') return { ...r, mods: [...r.mods, { stat: 'dmgMore', value: 10, more: true, when: u.mods.find((m) => m.when)?.when ?? 'vsElite' }] }
  const rule = SLOT_RULE[slot]
  // a unique that already fires that effect on that event keeps its own number
  return !rule || u.procs?.some((p) => p.on === rule.on && p.effect === rule.effect) ? r : { ...r, procs: [...(u.procs ?? []), rule] }
}

const roll = (stat: StatKey, lo: number, hi: number): UniqueMod => ({ stat, value: (lo + hi) / 2, lo, hi })
const more = (value: number, when: CondId): UniqueMod => ({ stat: 'dmgMore', value, more: true, when })
const u2 = (id: string, name: string, baseId: string, mods: UniqueMod[], procs: Proc[], text: string): UniqueDef =>
  ({ id: `u2_${id}`, name, baseId, minIlvl: 12, mods, ...(procs.length ? { procs } : {}), text })
export const WAVE3_UNIQUES: readonly UniqueDef[] = [
  u2('heartwood', 'Heartwood of Aroa', 'w_macana', [roll('dmgInc', 14, 22), roll('riposteDmg', 24, 36), more(20, 'afterParry')],
    [{ on: 'parry', effect: 'stun', value: 0.8, cooldown: 4 }], 'Cut from the tree the storm could not lift.'),
  u2('longshadow', 'Longshadow Azagaya', 'w_azagaya', [roll('critChance', 8, 12), roll('critDamage', 28, 42), more(25, 'vsStaggered')],
    [{ on: 'crit', effect: 'chain', value: 45 }], 'At dusk its shadow arrives first.'),
  u2('stormguaya', 'Stormcaller’s Guayacán', 'w_guayacan', [roll('skillDmg', 24, 36), roll('cooldownRed', 9, 14), more(15, 'afterSkill')],
    [{ on: 'skill', effect: 'storm', value: 12, cooldown: 6 }], 'Strung with a line of weather.'),
  u2('sevencuts', 'Pedernal of Seven Cuts', 'w_pedernal', [roll('attackSpeed', 9, 14), roll('dmgInc', 11, 17), more(18, 'fullStamina')],
    [{ on: 'hit', effect: 'haste', value: 10, chance: 0.15, cooldown: 3 }], 'The seventh is the one they notice.'),
  u2('noonmaker', 'Noon-Maker Atlatl', 'w_atlatl', [roll('dmgInc', 18, 26), more(30, 'far')],
    [{ on: 'kill', effect: 'nova', value: 80 }], 'Where the dart lands, no shadow stands.'),
  u2('drownedchoir', 'Choir of the Drowned', 'w_tidecall', [roll('lore', 14, 22), roll('skillDmg', 20, 30), roll('offeringGain', 16, 24)],
    [{ on: 'skill', effect: 'offering', value: 6 }], 'Every note is a name.'),
  u2('tidecutter', 'Tidecutter’s Oath', 'w_toledo', [roll('dmgInc', 18, 26), roll('critChance', 4, 7), more(40, 'afterParry')],
    [], 'Sworn on the ebb, kept on the flood.'),
  u2('firstbatey', 'Wall of the First Batey', 'o_targe', [roll('blockMit', 20, 30), roll('thorns', 11, 17), roll('resolve', 8, 12)],
    [{ on: 'block', effect: 'ward', value: 12, cooldown: 5 }], 'A stone from the plaza where the island first stood together.'),
  u2('eldermantle', 'Elder’s Mantle', 'c_breaker', [roll('lifeInc', 14, 22), roll('healInc', 20, 30)],
    [{ on: 'lowLife', effect: 'heal', value: 35, cooldown: 45 }], 'It has outlived everyone who wore it well.'),
  u2('longcrossing', 'Boots of the Long Crossing', 'b_surf', [roll('moveSpeed', 10, 14), roll('staminaRegen', 16, 24)],
    [{ on: 'dodge', effect: 'haste', value: 14, cooldown: 2.5 }], 'Resoled on nine shores.'),
  u2('stormhands', 'Hands that Hold the Storm', 'g_lodestone', [roll('spiritCostRed', 16, 24), roll('cooldownRed', 8, 12), roll('skillDmg', 16, 24)],
    [{ on: 'storm', effect: 'nova', value: 100, cooldown: 8 }], 'They hum before rain.'),
  u2('gildedvisor', 'Gilded Visor', 'h_crown', [roll('spirit', 30, 45), roll('offeringGain', 20, 35)],
    [{ on: 'kill', effect: 'spirit', value: 6, cooldown: 1 }], 'Taken from a governor who never lowered it.'),
]
// Mythics (spec 7.2): Abyssal bosses only, item level 60+. The signature is a hook (uniques.ts, combat.ts, stats.ts) or procs.
const my = (id: string, name: string, baseId: string, mods: UniqueMod[], rule: Pick<UniqueDef, 'hook' | 'procs'>, text: string): UniqueDef =>
  ({ id: `m_${id}`, name, baseId, minIlvl: 60, mythic: true, mods, ...rule, text })
export const MYTHICS: readonly UniqueDef[] = [
  my('conchheart', 'Conch-Heart of the Deep', 'a_ancestor', [roll('skillDmg', 40, 55), roll('cooldownRed', 15, 22)],
    { hook: 'skill_echo' }, 'Hold it to your ear and the sea answers twice.'),
  my('sunbreaker', 'Sunbreaker Macana', 'w_macana_5', [roll('dmgInc', 40, 55), { ...roll('dmgMore', 30, 40), more: true, when: 'vsBoss' }],
    { hook: 'fifth_nova' }, 'Four blows to ask. One to answer.'),
  my('stormcrown', 'Crown of the Silent Storm', 'helm_cloth_5', [roll('spirit', 40, 55), roll('stormGain', 30, 45)],
    { hook: 'long_storm' }, 'The thunder waits for the one who wears it.'),
  my('unbroken', 'The Unbroken Shore', 'chest_plate_5', [roll('lifeInc', 30, 40), roll('armorInc', 25, 35), roll('dmgRed', 8, 12)],
    { hook: 'last_breath' }, 'Every wave has tried.'),
  my('tidemaker', 'Tidemaker’s Greaves', 'boots_plate_5', [roll('moveSpeed', 25, 30), roll('dodgeWindow', 25, 35)],
    { procs: [{ on: 'dodge', effect: 'nova', value: 80 }, { on: 'dodge', effect: 'haste', value: 10 }] }, 'The sea steps where they step.'),
  my('firstcanoe', 'Ring of the First Canoe', 'r_ancestor',
    [roll('might', 12, 18), roll('grace', 12, 18), roll('lore', 12, 18), roll('resolve', 12, 18), roll('magicFind', 10, 15)],
    { hook: 'set_plus_one' }, 'Carved from the hull that found the islands.'),
]
// The Tide bosses' chase lists (spec 4.3): a listed id weighs CHASE_WEIGHT times as much when that boss drops a unique
export interface BossChase { ids: readonly string[]; extra: string; ember?: number; weaponBq?: number; mythic?: number }
export const CHASE_WEIGHT = 3
export const BOSS_CHASE: Readonly<Record<string, BossChase>> = {
  'The Ash Warden': { ids: ['u2_heartwood', 'u2_firstbatey', 'u2_eldermantle'], extra: 'Ember shard 12%', ember: 0.12 },
  'Captain Ibarra': { ids: ['u2_sevencuts', 'u2_longshadow', 'u2_tidecutter'], extra: 'Weapons roll at least 80% base quality', weaponBq: 0.8 },
  'Governor Valderrama': { ids: MYTHICS.map((u) => u.id), extra: 'Mythics three times as likely', mythic: 3 },
}
