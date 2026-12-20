// 0.19 socketables: gems (7 kinds x 5 grades) and glyphs (rites and invocations).
import type { GemDef, GemKind, InvocationDef, RiteDef, Slot, SocketKind, StatKey, StatMod } from '../types'

// Most sockets an item of this slot can have (BaseDef.maxSockets overrides).
export const SOCKET_MAX: Readonly<Record<Slot, number>> = {
  weapon: 2, offhand: 1, helm: 2, chest: 2, gloves: 0, legs: 2, boots: 0, amulet: 1, ring1: 1, ring2: 1,
}
export const socketKind = (slot: Slot): SocketKind =>
  slot === 'weapon' || slot === 'offhand' ? 'weapon' : slot === 'amulet' || slot === 'ring1' || slot === 'ring2' ? 'jewelry' : 'armor'

// ---------- gems ----------
// Each kind has one stat per place. The number is the grade-5 value (about one tier-5 affix of that stat); a lower grade is
// that value divided by GEM_GROWTH once per grade, so values grow about 1.6x a grade. Flat points round to whole numbers.
export const GEM_GROWTH = 1.6
const GEM_GRADES = ['Chipped', 'Rough', 'Cut', 'Fine', 'Cacique’s'] as const
const GEM_REQ = [1, 12, 24, 38, 52] as const
const GEM_NAME: Readonly<Record<GemKind, string>> = {
  jade: 'Jade', pearl: 'Pearl', amber: 'Amber', obsidian: 'Obsidian', coral: 'Coral', larimar: 'Larimar', guanin: 'Guanín',
}
type Place = readonly [StatKey, number] // stat, grade-5 value
const WHOLE: ReadonlySet<StatKey> = new Set<StatKey>(['might', 'grace', 'lore', 'resolve', 'armor', 'spirit', 'stamina', 'thorns'])
const GEM_STATS: Readonly<Record<GemKind, { weapon: Place; armor: Place; jewelry: Place }>> = {
  jade: { weapon: ['lifeOnHit', 7], armor: ['lifeInc', 15], jewelry: ['resolve', 16] },          // the body: life and healing
  pearl: { weapon: ['skillDmg', 15], armor: ['spirit', 19], jewelry: ['lore', 16] },             // the tide: skills and spirit
  amber: { weapon: ['poiseDmg', 15], armor: ['armor', 29], jewelry: ['might', 16] },             // the hide: poise and armour
  obsidian: { weapon: ['critDamage', 22], armor: ['thorns', 12], jewelry: ['critChance', 6] },   // the blade: crits and thorns
  coral: { weapon: ['attackSpeed', 7], armor: ['stamina', 26], jewelry: ['moveSpeed', 9] },      // the reef: speed and breath
  larimar: { weapon: ['cooldownRed', 8], armor: ['dmgRed', 12], jewelry: ['grace', 16] },        // the calm: cooldowns and poise
  guanin: { weapon: ['dmgInc', 15], armor: ['armorInc', 15], jewelry: ['magicFind', 15] },       // the cacique: might and fortune
}
const gemMod = ([stat, v5]: Place, grade: number): StatMod => {
  const v = v5 / GEM_GROWTH ** (5 - grade)
  return { stat, value: WHOLE.has(stat) ? Math.round(v) : Math.round(v * 10) / 10 }
}
export const GEMS: readonly GemDef[] = (Object.keys(GEM_STATS) as GemKind[]).flatMap((kind) =>
  GEM_GRADES.map((g, i): GemDef => ({
    id: `gem_${kind}_${i + 1}`, kind, grade: i + 1, name: `${g} ${GEM_NAME[kind]}`, reqLevel: GEM_REQ[i],
    weapon: gemMod(GEM_STATS[kind].weapon, i + 1), armor: gemMod(GEM_STATS[kind].armor, i + 1), jewelry: gemMod(GEM_STATS[kind].jewelry, i + 1),
  })))

// ---------- glyphs ----------
// A rite earns Offering when its event happens (frequent events a little, rare events a lot); an invocation spends it.
export const RITES: readonly RiteDef[] = [
  { id: 'glyph_r_areito', name: 'Areíto Beat', tier: 1, on: 'hit', gain: 5, cooldown: 0.4 },
  { id: 'glyph_r_cohoba', name: 'Cohoba Vision', tier: 1, on: 'crit', gain: 8, cooldown: 0.5 },
  { id: 'glyph_r_batey', name: 'Batey Tally', tier: 1, on: 'kill', gain: 12 },
  { id: 'glyph_r_cacique', name: 'Cacique’s Due', tier: 2, on: 'eliteKill', gain: 40 },
  { id: 'glyph_r_reed_wall', name: 'Reed Wall', tier: 2, on: 'parry', gain: 30 },
  { id: 'glyph_r_return_blow', name: 'Return Blow', tier: 2, on: 'riposte', gain: 25 },
  { id: 'glyph_r_heron', name: 'Heron Step', tier: 1, on: 'dodge', gain: 20, cooldown: 1 },
  { id: 'glyph_r_ceiba', name: 'Ceiba Stand', tier: 1, on: 'block', gain: 20, cooldown: 1 },
  { id: 'glyph_r_scar', name: 'Blood Scar', tier: 1, on: 'hurt', gain: 12, cooldown: 1 },
  { id: 'glyph_r_fallen_stance', name: 'Fallen Stance', tier: 2, on: 'stagger', gain: 18 },
  { id: 'glyph_r_takedown', name: 'Hunter’s Mark', tier: 2, on: 'takedown', gain: 25 },
  { id: 'glyph_r_tidecaller', name: 'Tidecaller’s Hymn', tier: 1, on: 'skill', gain: 14 },
  { id: 'glyph_r_huracan', name: 'Huracán’s Offering', tier: 3, on: 'storm', gain: 45 },
  { id: 'glyph_r_heavy_hand', name: 'Heavy Hand', tier: 1, on: 'heavy', gain: 10 },
  { id: 'glyph_r_last_ember', name: 'Last Ember', tier: 3, on: 'lowLife', gain: 50, cooldown: 20 },
  { id: 'glyph_r_vigil', name: 'Night Vigil', tier: 1, on: 'tick', gain: 3 },
]

export const INVOCATIONS: readonly InvocationDef[] = [
  { id: 'glyph_i_atabey_balm', name: 'Atabey’s Balm', tier: 1, cost: 80, effect: 'heal', value: 5, cooldown: 4 },
  { id: 'glyph_i_zemi_breath', name: 'Zemi’s Breath', tier: 1, cost: 80, effect: 'spirit', value: 18, cooldown: 3 },
  { id: 'glyph_i_cassava_gourd', name: 'Cassava Gourd', tier: 1, cost: 80, effect: 'stamina', value: 20, cooldown: 3 },
  { id: 'glyph_i_batey_tribute', name: 'Batey Tribute', tier: 1, cost: 90, effect: 'gold', value: 26, cooldown: 5 },
  { id: 'glyph_i_surf_burst', name: 'Surf Burst', tier: 2, cost: 120, effect: 'nova', value: 70, cooldown: 4 },
  { id: 'glyph_i_eel_lash', name: 'Lash of the Eels', tier: 2, cost: 130, effect: 'chain', value: 55, cooldown: 3 },
  { id: 'glyph_i_wind_areito', name: 'Wind Areíto', tier: 2, cost: 120, effect: 'haste', value: 20, cooldown: 6 },
  { id: 'glyph_i_owl_eye', name: 'Eye of the Owl', tier: 2, cost: 120, effect: 'focus', value: 20, cooldown: 6 },
  { id: 'glyph_i_jaguar_spirit', name: 'Jaguar Spirit', tier: 2, cost: 140, effect: 'fury', value: 28, cooldown: 6 },
  { id: 'glyph_i_ceiba_bark', name: 'Ceiba Bark', tier: 2, cost: 140, effect: 'ward', value: 20, cooldown: 6 },
  { id: 'glyph_i_coral_aegis', name: 'Coral Aegis', tier: 2, cost: 150, effect: 'shield', value: 3.5, cooldown: 12 },
  { id: 'glyph_i_huracan_breath', name: 'Huracán’s Breath', tier: 2, cost: 140, effect: 'storm', value: 7, cooldown: 6 },
  { id: 'glyph_i_cemi_gaze', name: 'Gaze of the Cemí', tier: 3, cost: 220, effect: 'stun', value: 1.4, cooldown: 10 },
  { id: 'glyph_i_mother_mercy', name: 'Mercy of the Mother', tier: 3, cost: 240, effect: 'heal', value: 6, cooldown: 6 },
  { id: 'glyph_i_yocahu_wrath', name: 'Yocahú’s Wrath', tier: 3, cost: 260, effect: 'nova', value: 85, cooldown: 8 },
  { id: 'glyph_i_cacique_hunt', name: 'Hunt of the Cacique', tier: 3, cost: 300, effect: 'fury', value: 32, cooldown: 10 },
]
