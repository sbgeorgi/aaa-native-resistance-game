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
  // ---------- 0.27 weapons from the painted designs ----------
  { id: 'moonwake_crescent', name: 'Moonwake Crescent', baseId: 'w_tidecall_4',
    mods: [{ stat: 'lore', value: 22 }, { stat: 'cooldownRed', value: 12 }, { stat: 'skillDmg', value: 40, when: 'healthy' }],
    procs: [{ on: 'skill', effect: 'ward', value: 10, cooldown: 6 }], text: 'The night tide rises when she lifts it.' },
  { id: 'squallglass_macana', name: 'Squall-Glass Macana', baseId: 'w_macana_5',
    mods: [{ stat: 'might', value: 26 }, { stat: 'stormGain', value: 35 }, { stat: 'dmgInc', value: 45, when: 'stormReady' }],
    procs: [{ on: 'heavy', effect: 'chain', value: 60, cooldown: 4 }], text: 'A squall caught in stone, still looking for the way out.' },
  { id: 'canoebreaker_macana', name: 'Canoebreaker', baseId: 'w_macana_3',
    mods: [{ stat: 'might', value: 16 }, { stat: 'poiseDmg', value: 30 }, { stat: 'dmgInc', value: 35, when: 'vsElite' }],
    procs: [{ on: 'heavy', effect: 'nova', value: 45, cooldown: 5 }], text: 'One swing for the hull, one for the rower.' },
  { id: 'boneshoal_club', name: 'Boneshoal Club', baseId: 'w_macana_2',
    mods: [{ stat: 'might', value: 10 }, { stat: 'thorns', value: 30 }, { stat: 'dmgInc', value: 35, when: 'wounded' }],
    procs: [{ on: 'hurt', effect: 'nova', value: 35, cooldown: 5 }], text: 'Grown on the shoal that opened a hundred keels.' },
  { id: 'redreef_fork', name: 'Red Reef Fork', baseId: 'w_azagaya_4',
    mods: [{ stat: 'grace', value: 20 }, { stat: 'critChance', value: 8 }, { stat: 'dmgInc', value: 40, when: 'afterDodge' }],
    procs: [{ on: 'crit', effect: 'heal', value: 2, cooldown: 3 }], text: 'Cut from the living reef, and it has not noticed.' },
  { id: 'emberglass_tooth', name: 'Ember-Glass Tooth', baseId: 'w_pedernal_3',
    mods: [{ stat: 'grace', value: 15 }, { stat: 'critDamage', value: 35 }, { stat: 'dmgInc', value: 40, when: 'healthy' }],
    procs: [{ on: 'crit', effect: 'nova', value: 40, chance: 0.25, cooldown: 2 }], text: 'Still warm from the mountain’s throat.' },
  { id: 'redplume_warbow', name: 'Redplume War Bow', baseId: 'w_guayacan_5',
    mods: [{ stat: 'grace', value: 26 }, { stat: 'critChance', value: 9 }, { stat: 'dmgInc', value: 45, when: 'fullStamina' }],
    procs: [{ on: 'kill', effect: 'haste', value: 14, cooldown: 4 }], text: 'The war canoes knew its feathers.' },
  { id: 'dawnfire_atlatl', name: 'Dawnfire Thrower', baseId: 'w_atlatl_4',
    mods: [{ stat: 'lore', value: 20 }, { stat: 'skillDmg', value: 30 }, { stat: 'dmgInc', value: 40, when: 'vsElite' }],
    procs: [{ on: 'crit', effect: 'chain', value: 45, chance: 0.3 }], text: 'It throws the first light ahead of the sun.' },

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
  { id: 'war_fotuto', name: 'Fotuto of the War Canoes', baseId: 'off_totem_3',
    mods: [{ stat: 'resolve', value: 16 }, { stat: 'spirit', value: 20 }, { stat: 'dmgInc', value: 30, when: 'afterKill' }],
    procs: [{ on: 'skill', effect: 'fury', value: 12, cooldown: 6 }], text: 'One long note, and every paddle bites together.' },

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

  { id: 'cowrie_band', name: 'Shell-Trader’s Band', baseId: 'helm_cloth_2', set: 'cowrie',
    mods: [{ stat: 'goldFind', value: 30 }, { stat: 'spirit', value: 12 }, { stat: 'cooldownRed', value: 6 }],
    procs: [{ on: 'kill', effect: 'gold', value: 10, chance: 0.2 }], text: 'Every shell on it was once a fair price.' },
  { id: 'noonray_diadem', name: 'Noonray Diadem', baseId: 'helm_cloth_4',
    mods: [{ stat: 'lore', value: 16 }, { stat: 'stormGain', value: 30 }, { stat: 'skillDmg', value: 30, when: 'stormReady' }],
    procs: [{ on: 'storm', effect: 'spirit', value: 20 }], text: 'Noon stands on the brow and does not set.' },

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

  { id: 'cowrie_vest', name: 'Cowrie-Counter’s Vest', baseId: 'chest_hide_4', set: 'cowrie',
    mods: [{ stat: 'lifeInc', value: 14 }, { stat: 'goldFind', value: 25 }, { stat: 'dmgRed', value: 10, when: 'healthy' }],
    procs: [{ on: 'hurt', effect: 'ward', value: 10, cooldown: 8 }], text: 'A fortune worn where a blade must get through it first.' },
  { id: 'farreef_shawl', name: 'Shawl of the Far Reef', baseId: 'chest_cloth_4',
    mods: [{ stat: 'spirit', value: 24 }, { stat: 'shieldDur', value: 25 }, { stat: 'cooldownRed', value: 10 }],
    procs: [{ on: 'skill', effect: 'shield', value: 2, cooldown: 10 }], text: 'The spray breaks before it reaches the wearer.' },
  { id: 'blackglass_cuirass', name: 'Blackglass Cuirass', baseId: 'chest_plate_4',
    mods: [{ stat: 'thorns', value: 40 }, { stat: 'armorInc', value: 22 }, { stat: 'dmgInc', value: 30, when: 'afterParry' }],
    procs: [{ on: 'hurt', effect: 'nova', value: 45, cooldown: 5 }], text: 'Each scale was knapped from the mountain that burns.' },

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

  { id: 'cowrie_bracers', name: 'Tallyshell Bracers', baseId: 'gloves_hide_3', set: 'cowrie',
    mods: [{ stat: 'attackSpeed', value: 8 }, { stat: 'magicFind', value: 18 }, { stat: 'critChance', value: 8, when: 'afterKill' }],
    procs: [{ on: 'crit', effect: 'stamina', value: 5, chance: 0.3 }], text: 'The tally is kept on the wrist, where no trader can lose it.' },
  { id: 'guanin_breakers', name: 'Guanín Breakwaters', baseId: 'gloves_plate_3',
    mods: [{ stat: 'might', value: 12 }, { stat: 'parryWindow', value: 14 }, { stat: 'riposteDmg', value: 25 }],
    procs: [{ on: 'parry', effect: 'shield', value: 2, cooldown: 8 }], text: 'They ring once for every blow turned aside.' },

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

  { id: 'cowrie_skirt', name: 'Market-Tide Nagua', baseId: 'legs_cloth_3', set: 'cowrie',
    mods: [{ stat: 'moveSpeed', value: 8 }, { stat: 'staminaRegen', value: 18 }, { stat: 'dmgInc', value: 20, when: 'afterDodge' }],
    procs: [{ on: 'dodge', effect: 'stamina', value: 4, cooldown: 2 }], text: 'It clicks like shingle when the tide is paying.' },
  { id: 'redsurf_warskirt', name: 'Red Surf War-Nagua', baseId: 'legs_cloth_2',
    mods: [{ stat: 'might', value: 10 }, { stat: 'lifeOnHit', value: 3 }, { stat: 'dmgInc', value: 30, when: 'wounded' }],
    procs: [{ on: 'kill', effect: 'fury', value: 10, cooldown: 3 }], text: 'Dyed the colour of the water after a long fight.' },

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
  { id: 'halfmoon_guanin', name: 'Half-Moon Guanín', baseId: 'a_guanin_disc',
    mods: [{ stat: 'lore', value: 14 }, { stat: 'cooldownRed', value: 10 }, { stat: 'skillDmg', value: 25, when: 'afterSkill' }],
    procs: [{ on: 'skill', effect: 'spirit', value: 4, cooldown: 3 }], text: 'A dent for every night it was beaten by.' },
  { id: 'squall_glass', name: 'Squall-Glass Drop', baseId: 'a_storm_eye',
    mods: [{ stat: 'stormGain', value: 35 }, { stat: 'critChance', value: 8 }, { stat: 'skillDmg', value: 35, when: 'stormReady' }],
    procs: [{ on: 'crit', effect: 'chain', value: 40, chance: 0.25 }], text: 'Traded off a wreck. The weather inside never settled.' },
  { id: 'reefhunters_bib', name: 'Reef Hunter’s Bib', baseId: 'a_tooth',
    mods: [{ stat: 'might', value: 14 }, { stat: 'lifeInc', value: 10 }, { stat: 'dmgInc', value: 30, when: 'vsBeast' }],
    procs: [{ on: 'kill', effect: 'heal', value: 2, chance: 0.25 }], text: 'A shell for every shore, a tooth for every swim home.' },
  { id: 'little_canoa', name: 'The Little Canoa', baseId: 'a_pearl',
    mods: [{ stat: 'moveSpeed', value: 8 }, { stat: 'staminaRegen', value: 20 }, { stat: 'dmgRed', value: 10, when: 'afterDodge' }],
    procs: [{ on: 'dodge', effect: 'stamina', value: 8, cooldown: 3 }], text: 'Its rope is tied to nothing. It has never drifted.' },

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
  { id: 'banked_ember', name: 'Banked Ember', baseId: 'r_ember',
    mods: [{ stat: 'might', value: 14 }, { stat: 'critDamage', value: 30 }, { stat: 'dmgInc', value: 35, when: 'wounded' }],
    procs: [{ on: 'hurt', effect: 'nova', value: 45, cooldown: 6 }], text: 'It cracked in the fire and kept burning through the cracks.' },
  { id: 'red_reef_crown', name: 'Red Reef Crown', baseId: 'r_coral',
    mods: [{ stat: 'resolve', value: 10 }, { stat: 'thorns', value: 14 }, { stat: 'lifeOnHit', value: 4 }],
    procs: [{ on: 'hurt', effect: 'ward', value: 8, cooldown: 8 }], text: 'Cut from a living reef. It has not stopped growing.' },
  { id: 'deepwater_claw', name: 'Claw of the Deep Water', baseId: 'r_ancestor',
    mods: [{ stat: 'lore', value: 22 }, { stat: 'cooldownRed', value: 10 }, { stat: 'spirit', value: 30 }, { stat: 'skillDmg', value: 30, when: 'healthy' }],
    procs: [{ on: 'skill', effect: 'spirit', value: 5, cooldown: 3 }], text: 'Blue as the water past the last reef, where no line finds bottom.' },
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
  // the shell-trader's four: unique pieces (UniqueDef.set), so they never roll as green set items
  { id: 'cowrie', name: 'The Cowrie Tally', uniquesOnly: true,
    allowedBases: ['helm_cloth_2', 'chest_hide_4', 'gloves_hide_3', 'legs_cloth_3'],
    twoPiece: [{ stat: 'goldFind', value: 25 }, { stat: 'magicFind', value: 12 }],
    threePiece: [],
    fourPiece: [{ stat: 'lifeOnKill', value: 10 }, { stat: 'dmgInc', value: 25, when: 'afterKill' }, { stat: 'moveSpeed', value: 8 }] },
]

// ---------- 0.24 (spec 7): 12 ranged uniques, 6 Mythics, and ranges plus one rule for the 43 uniques above ----------
// A ranged mod reads item.uRolls; `value` is the centre, so a 0.23 copy (no uRolls) reads the number it always had.
const r = (stat: StatKey, lo: number, hi: number, when?: CondId): UniqueMod => ({ stat, value: (lo + hi) / 2, lo, hi, ...(when ? { when } : {}) })
const more = (value: number, when: CondId): UniqueMod => ({ stat: 'dmgMore', value, when, more: true })
const u2 = (id: string, name: string, baseId: string, mods: UniqueMod[], procs: Proc[]): UniqueDef => ({ id, name, baseId, mods, procs, minIlvl: 12 })

export const ARMORY2_UNIQUES: readonly UniqueDef[] = [
  u2('u2_heartwood', 'Heartwood of Aroa', 'w_macana', [r('dmgInc', 14, 22), r('riposteDmg', 24, 36), more(20, 'afterParry')], [{ on: 'parry', effect: 'stun', value: 0.8, cooldown: 4 }]),
  u2('u2_longshadow', 'Longshadow Azagaya', 'w_azagaya', [r('critChance', 8, 12), r('critDamage', 28, 42), more(25, 'vsStaggered')], [{ on: 'crit', effect: 'chain', value: 45 }]),
  u2('u2_stormguaya', 'Stormcaller’s Guayacán', 'w_guayacan', [r('skillDmg', 24, 36), r('cooldownRed', 9, 14), more(15, 'afterSkill')], [{ on: 'skill', effect: 'storm', value: 12, cooldown: 6 }]),
  u2('u2_sevencuts', 'Pedernal of Seven Cuts', 'w_pedernal', [r('attackSpeed', 9, 14), r('dmgInc', 11, 17), more(18, 'fullStamina')], [{ on: 'hit', effect: 'haste', value: 10, chance: 0.15, cooldown: 3 }]),
  u2('u2_noonmaker', 'Noon-Maker Atlatl', 'w_atlatl', [r('dmgInc', 18, 26), more(30, 'far')], [{ on: 'kill', effect: 'nova', value: 80 }]),
  u2('u2_drownedchoir', 'Choir of the Drowned', 'w_tidecall', [r('lore', 14, 22), r('skillDmg', 20, 30), r('offeringGain', 16, 24)], [{ on: 'skill', effect: 'offering', value: 6 }]),
  u2('u2_tidecutter', 'Tidecutter’s Oath', 'w_toledo', [r('dmgInc', 18, 26), r('critChance', 4, 7), more(40, 'afterParry')], []),
  u2('u2_firstbatey', 'Wall of the First Batey', 'o_targe', [r('blockMit', 20, 30), r('thorns', 11, 17), r('resolve', 8, 12)], [{ on: 'block', effect: 'ward', value: 12, cooldown: 5 }]),
  u2('u2_eldermantle', 'Elder’s Mantle', 'c_breaker', [r('lifeInc', 14, 22), r('healInc', 20, 30)], [{ on: 'lowLife', effect: 'heal', value: 35, cooldown: 45 }]),
  u2('u2_longcrossing', 'Boots of the Long Crossing', 'b_surf', [r('moveSpeed', 10, 14), r('staminaRegen', 16, 24)], [{ on: 'dodge', effect: 'haste', value: 14, cooldown: 2.5 }]),
  u2('u2_stormhands', 'Hands that Hold the Storm', 'g_lodestone', [r('spiritCostRed', 16, 24), r('cooldownRed', 8, 12), r('skillDmg', 16, 24)], [{ on: 'storm', effect: 'nova', value: 100, cooldown: 8 }]),
  u2('u2_gildedvisor', 'Gilded Visor', 'h_crown', [r('spirit', 30, 45), r('offeringGain', 20, 35)], [{ on: 'kill', effect: 'spirit', value: 6, cooldown: 1 }]),
]

// signature: the part of a Mythic that is neither a modifier nor a proc (combat.ts reads the unique id)
const mythic = (id: string, name: string, baseId: string, mods: UniqueMod[], signature: string, procs: Proc[] = []): UniqueDef =>
  ({ id, name, baseId, mods, procs, mythic: true, minIlvl: 60, ...(signature ? { signature } : {}) })

export const MYTHIC_UNIQUES: readonly UniqueDef[] = [
  mythic('m_conchheart', 'Conch-Heart of the Deep', 'a_shell', [r('skillDmg', 40, 55), r('cooldownRed', 15, 22)], 'A skill cast has a 50% chance to repeat at half power.'),
  mythic('m_sunbreaker', 'Sunbreaker Macana', 'w_macana_5', [r('dmgInc', 40, 55), { ...r('dmgMore', 30, 40, 'vsBoss'), more: true }], 'Every 5th hit bursts for 150% of the strike.'),
  mythic('m_stormcrown', 'Crown of the Silent Storm', 'helm_plate_5', [r('spirit', 40, 55), r('stormGain', 30, 45)], 'The Storm lasts twice as long; a kill during it adds 6 storm.'),
  mythic('m_unbroken', 'The Unbroken Shore', 'chest_plate_5', [r('lifeInc', 30, 40), r('armorInc', 25, 35), r('dmgRed', 8, 12)], 'Once a minute a killing blow leaves you at 1 life and heals 20%.'),
  mythic('m_tidemaker', 'Tidemaker’s Greaves', 'boots_plate_5', [r('moveSpeed', 25, 30), r('dodgeWindow', 25, 35)], '',
    [{ on: 'dodge', effect: 'nova', value: 80 }, { on: 'dodge', effect: 'haste', value: 10 }]),
  mythic('m_firstcanoe', 'Ring of the First Canoe', 'r_serpent', [r('might', 12, 18), r('grace', 12, 18), r('lore', 12, 18), r('resolve', 12, 18), r('magicFind', 10, 15)], 'Counts as one more piece of every set you wear.'),
]

// The Tide trial bosses' chase lists (spec 4.3): each listed id weighs x3 on that boss. Keys are TIDE_TIERS trialBoss names.
export const BOSS_LEDGER: Readonly<Record<string, { chase: readonly string[]; weaponBq?: number; emberShard?: number; mythicMult?: number }>> = {
  'The Ash Warden': { chase: ['u2_heartwood', 'u2_firstbatey', 'u2_eldermantle'], emberShard: 0.12 },
  'Captain Ibarra': { chase: ['u2_sevencuts', 'u2_longshadow', 'u2_tidecutter'], weaponBq: 0.8 },
  'Governor Valderrama': { chase: MYTHIC_UNIQUES.map((u) => u.id), mythicMult: 3 },
}

// Every unique above has a rule: weapons a more entry under the condition their own mods imply, the rest one proc by slot.
const SLOT_RULE: Readonly<Partial<Record<Slot, Proc>>> = {
  offhand: { on: 'block', effect: 'ward', value: 8, cooldown: 6 },
  helm: { on: 'skill', effect: 'spirit', value: 5, cooldown: 3 },
  chest: { on: 'lowLife', effect: 'heal', value: 20, cooldown: 60 },
  gloves: { on: 'crit', effect: 'fury', value: 6, cooldown: 6 },
  legs: { on: 'hurt', effect: 'ward', value: 6, cooldown: 8 },
  boots: { on: 'dodge', effect: 'haste', value: 8, cooldown: 4 },
  amulet: { on: 'eliteKill', effect: 'offering', value: 3 },
  ring1: { on: 'kill', effect: 'storm', value: 2, cooldown: 1 },
}
export function patchUnique(u: UniqueDef, slot: Slot): UniqueDef {
  const mods: UniqueMod[] = u.mods.map((m) => ({ ...m, lo: Math.round(m.value * 80) / 100, hi: Math.round(m.value * 120) / 100 }))
  if (slot === 'weapon') return { ...u, mods: [...mods, more(10, u.mods.find((m) => m.when)?.when ?? 'vsElite')] }
  const rule = SLOT_RULE[slot]
  return { ...u, mods, ...(rule ? { procs: [...(u.procs ?? []), rule] } : {}) }
}
