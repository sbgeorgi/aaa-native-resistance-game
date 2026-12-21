// 0.19 affix families, added to the 20 of data.ts.
// A conditional family has the id `${stat}_${when}` and a scale 1.5x to 2x that of its stat's unconditional family.
import type { AffixFamilyDef, AffixGroup, AffixKind, AffixSide, AffixTag, CondId, Slot, StatKey } from '../types'

const P: AffixSide = 'prefix'
const S: AffixSide = 'suffix'
const JEW: readonly Slot[] = ['amulet', 'ring1', 'ring2']
const WPN: readonly Slot[] = ['weapon', 'gloves', ...JEW]
const WPN_OFF: readonly Slot[] = ['weapon', 'offhand', 'gloves', ...JEW]
const SCHOOL: readonly Slot[] = ['weapon', 'gloves', 'ring1', 'ring2']
const DEF: readonly Slot[] = ['helm', 'chest', 'legs', 'offhand']
const ARMOUR: readonly Slot[] = ['offhand', 'helm', 'chest', 'gloves', 'legs', 'boots']

const u = (stat: StatKey, side: AffixSide, kind: AffixKind, scale: number, slots: readonly Slot[]): AffixFamilyDef => ({ id: stat, side, kind, scale, slots, stat })
const c = (stat: StatKey, when: CondId, side: AffixSide, scale: number, slots: readonly Slot[]): AffixFamilyDef =>
  ({ id: `${stat}_${when}`, side, kind: 'pct', scale, slots, stat, when })

export const NEW_AFFIX_FAMILIES: readonly AffixFamilyDef[] = [
  // one unconditional family per new stat (and lifeRegen, which had none)
  u('might', P, 'flatAttr', 1.0, ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'legs', ...JEW]),
  u('grace', P, 'flatAttr', 1.0, ['weapon', 'offhand', 'helm', 'gloves', 'legs', 'boots', ...JEW]),
  u('lore', S, 'flatAttr', 1.0, ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'legs', ...JEW]),
  u('resolve', S, 'flatAttr', 1.0, ['offhand', 'helm', 'chest', 'gloves', 'legs', 'boots', ...JEW]),
  u('armor', P, 'flatArmor', 1.0, ARMOUR),
  u('armorInc', P, 'pct', 0.8, ARMOUR),
  u('skillDmg', P, 'pct', 1.0, WPN_OFF),
  u('poiseDmg', P, 'pct', 1.0, ['weapon', 'offhand', 'gloves', 'amulet']),
  u('lifeOnKill', S, 'flatKill', 1.0, ['weapon', 'gloves', 'boots', ...JEW]),
  u('spiritOnKill', S, 'flatKill', 0.6, ['weapon', 'helm', ...JEW]),
  u('staminaOnKill', S, 'flatKill', 0.8, ['weapon', 'chest', 'gloves', 'legs', 'boots', ...JEW]),
  u('healInc', P, 'pct', 0.7, ['helm', 'chest', 'legs', 'boots', ...JEW]),
  u('thorns', P, 'flatKill', 1.5, ARMOUR),
  u('shieldDur', S, 'pct', 1.0, ['offhand', 'helm', 'chest', 'legs', ...JEW]),
  u('offeringGain', S, 'pct', 1.0, ['weapon', 'offhand', 'helm', ...JEW]),
  u('cooldownRed', S, 'pct', 0.5, ['weapon', 'offhand', 'helm', 'gloves', 'legs', ...JEW]),
  u('lifeRegen', S, 'pct', 1.0, ['helm', 'chest', 'legs', 'boots', ...JEW]), // the check wants every stat to have a family, lifeRegen had none

  // damage against a kind of target
  c('dmgInc', 'vsStaggered', P, 1.6, WPN_OFF),
  c('dmgInc', 'vsElite', S, 1.6, WPN),
  c('dmgInc', 'vsBoss', S, 1.7, WPN),
  c('dmgInc', 'vsBeast', S, 1.6, WPN),
  c('dmgInc', 'vsInvader', S, 1.6, WPN),
  c('dmgInc', 'vsHealthy', P, 1.5, WPN),
  c('dmgInc', 'vsWounded', P, 1.5, WPN),
  c('dmgInc', 'rear', P, 1.6, WPN),
  c('dmgInc', 'near', S, 1.5, WPN),
  c('dmgInc', 'far', P, 1.5, WPN),
  // damage in a self state
  c('dmgInc', 'healthy', P, 1.5, WPN_OFF),
  c('dmgInc', 'afterKill', S, 1.6, WPN),
  c('dmgInc', 'stormReady', P, 1.7, WPN),
  // damage by weapon school (one per school)
  c('dmgInc', 'school0', P, 1.7, SCHOOL),
  c('dmgInc', 'school1', S, 1.7, SCHOOL),
  c('dmgInc', 'school2', P, 1.7, SCHOOL),
  c('dmgInc', 'school3', S, 1.7, SCHOOL),
  c('dmgInc', 'school4', P, 1.7, SCHOOL),
  c('dmgInc', 'school5', S, 1.7, SCHOOL),
  c('dmgInc', 'school6', P, 1.7, SCHOOL),
  // other offence
  c('critChance', 'afterDodge', S, 0.7, WPN),
  c('critChance', 'vsStaggered', P, 0.7, WPN),
  c('critChance', 'rear', S, 0.7, WPN),
  c('critChance', 'fullStamina', P, 0.7, WPN),
  c('critDamage', 'vsBoss', S, 2.6, ['weapon', 'amulet']),
  c('critDamage', 'near', P, 2.6, ['weapon', 'amulet']),
  c('skillDmg', 'afterSkill', P, 1.7, WPN_OFF),
  c('skillDmg', 'stormReady', S, 1.7, WPN_OFF),
  c('skillDmg', 'vsElite', S, 1.7, WPN_OFF),
  c('poiseDmg', 'afterParry', S, 1.7, ['weapon', 'offhand', 'gloves']),
  c('attackSpeed', 'afterParry', S, 0.9, ['weapon', 'gloves', 'boots']),
  c('cooldownRed', 'afterSkill', P, 0.9, ['weapon', 'offhand', 'helm', 'gloves', ...JEW]),
  // defence and movement
  c('dmgRed', 'wounded', S, 1.4, DEF),
  c('dmgRed', 'guarding', P, 1.4, DEF),
  c('dmgRed', 'afterHurt', S, 1.4, DEF),
  c('dmgRed', 'shielded', P, 1.4, DEF),
  c('blockMit', 'afterParry', S, 1.4, ['offhand', 'chest', 'legs']),
  c('armorInc', 'guarding', P, 1.4, ARMOUR),
  c('healInc', 'wounded', S, 1.2, ['helm', 'chest', 'legs', ...JEW]),
  c('moveSpeed', 'afterKill', S, 1.05, ['boots']),
  c('moveSpeed', 'sailing', P, 1.05, ['boots', 'legs']),
  c('staminaRegen', 'afterDodge', S, 1.75, ['boots', 'legs', 'chest']),
]

// ---------- 0.24 generator rules: weight, minIlvl, tags, group, retired (ITEMIZATION_SPEC 3.3). Slots, sides and scales are untouched. ----------
// [weight, minIlvl, tags] of the unconditional families. A family missing here keeps the defaults (100, 1, no tags).
type Meta = readonly [number, number, readonly AffixTag[]]
const CORE_META: Readonly<Record<string, Meta>> = {
  dmgInc: [130, 1, ['off']], lifeInc: [120, 1, ['def']], critChance: [90, 6, ['off', 'spd']], critDamage: [80, 12, ['off']],
  attackSpeed: [80, 6, ['off', 'spd']], blockMit: [90, 1, ['def']], parryWindow: [90, 1, ['def', 'utl']], riposteDmg: [90, 6, ['off']],
  spirit: [110, 1, ['res']], stamina: [110, 1, ['res']], moveSpeed: [80, 1, ['spd', 'utl']], dmgRed: [90, 1, ['def']],
  lifeOnHit: [90, 1, ['res']], goldFind: [40, 1, ['eco']], xpGain: [40, 1, ['eco']], magicFind: [40, 12, ['eco']],
  spiritCostRed: [80, 6, ['res']], staminaCostRed: [80, 6, ['res']], staminaRegen: [100, 1, ['res']], stormGain: [60, 6, ['utl']],
  might: [100, 1, ['atr']], grace: [100, 1, ['atr']], lore: [100, 1, ['atr']], resolve: [100, 1, ['atr']],
  armor: [110, 1, ['def']], armorInc: [80, 12, ['def']], skillDmg: [100, 1, ['off']], poiseDmg: [70, 1, ['off']],
  lifeOnKill: [90, 1, ['res']], spiritOnKill: [80, 1, ['res']], staminaOnKill: [80, 1, ['res']], healInc: [80, 1, ['def']],
  thorns: [50, 12, ['def']], shieldDur: [70, 6, ['utl']], offeringGain: [70, 12, ['res']], cooldownRed: [70, 20, ['utl']],
  lifeRegen: [70, 1, ['def']],
}
// Conditional families: weight 55, tags by what the stat does. Item level gates by family id.
const COND_TAG: Readonly<Partial<Record<StatKey, readonly AffixTag[]>>> = {
  dmgInc: ['off'], critChance: ['off'], critDamage: ['off'], skillDmg: ['off'], poiseDmg: ['off'],
  dmgRed: ['def'], blockMit: ['def'], armorInc: ['def'], healInc: ['def'],
  moveSpeed: ['spd'], staminaRegen: ['spd'], attackSpeed: ['spd'], cooldownRed: ['spd'],
}
const COND_MIN_ILVL: Readonly<Record<string, number>> = {
  dmgInc_vsElite: 6, skillDmg_vsElite: 6, dmgInc_vsBoss: 12, critDamage_vsBoss: 12,
  dmgInc_stormReady: 20, skillDmg_stormReady: 20, attackSpeed_afterParry: 20, cooldownRed_afterSkill: 20,
}
// A foe's faction is not something the player causes in a fight: one of these is nearly always on and the other nearly dead
export const RETIRED_FAMILIES: readonly string[] = ['dmgInc_vsBeast', 'dmgInc_vsInvader']
// A conditional is `${stat}_${when}`.
function groupOf(f: AffixFamilyDef): AffixGroup | undefined {
  if (['might', 'grace', 'lore', 'resolve'].includes(f.id)) return 'attr'
  if (!f.when) return undefined
  if (f.stat === 'dmgInc') return 'cond_dmg'
  if (f.stat === 'critChance' || f.stat === 'critDamage') return 'cond_crit'
  if (f.stat === 'dmgRed' || f.id === 'blockMit_afterParry' || f.id === 'armorInc_guarding' || f.id === 'armor_guarding') return 'cond_def'
  return undefined
}
export function withMeta(f: AffixFamilyDef): AffixFamilyDef {
  const group = groupOf(f)
  const retired = RETIRED_FAMILIES.includes(f.id)
  if (!f.when) {
    const m = CORE_META[f.id]
    return { ...f, ...(m ? { weight: m[0], minIlvl: m[1], tags: m[2] } : {}), ...(group ? { group } : {}) }
  }
  const school = f.when.startsWith('school')
  const weight = school ? 40 : f.id === 'moveSpeed_sailing' ? 20 : 55
  const minIlvl = COND_MIN_ILVL[f.id]
  const tags = COND_TAG[f.stat]
  return { ...f, weight, ...(minIlvl ? { minIlvl } : {}), ...(tags ? { tags } : {}), ...(group ? { group } : {}), ...(retired ? { retired: true as const } : {}) }
}
