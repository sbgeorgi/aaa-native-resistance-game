// 0.19 affix families, added to the 20 of data.ts.
// A conditional family has the id `${stat}_${when}` and a scale 1.5x to 2x that of its stat's unconditional family.
import type { AffixBridge, AffixFamilyDef, AffixGroup, AffixKind, AffixProcTemplate, AffixSide, AffixTag, CondId, Slot, StatKey } from '../types'

const P: AffixSide = 'prefix'
const S: AffixSide = 'suffix'
const JEW: readonly Slot[] = ['amulet', 'ring1', 'ring2']
const RINGS: readonly Slot[] = ['ring1', 'ring2']
const WPN: readonly Slot[] = ['weapon', 'gloves', ...JEW]
const WPN_OFF: readonly Slot[] = ['weapon', 'offhand', 'gloves', ...JEW]
const SCHOOL: readonly Slot[] = ['weapon', 'gloves', 'ring1', 'ring2']
const DEF: readonly Slot[] = ['helm', 'chest', 'legs', 'offhand']
const ARMOUR: readonly Slot[] = ['offhand', 'helm', 'chest', 'gloves', 'legs', 'boots']

const u = (stat: StatKey, side: AffixSide, kind: AffixKind, scale: number, slots: readonly Slot[]): AffixFamilyDef => ({ id: stat, side, kind, scale, slots, stat })
const c = (stat: StatKey, when: CondId, side: AffixSide, scale: number, slots: readonly Slot[]): AffixFamilyDef =>
  ({ id: `${stat}_${when}`, side, kind: 'pct', scale, slots, stat, when })

// Tenet builders: weight, first tier and the item level of that tier's gate (AFFIX_TIER_GATES[firstTier - 1]) are explicit; withMeta leaves them alone.
const TIER_GATE = [1, 6, 12]
const TENET_NAME: Readonly<Record<string, string>> = {
  t_killBurst: 'Breaking Wave', t_critSurge: 'Surge Tide', t_parryStun: 'Jarring Parry', t_parryHeal: 'Steadying Breath', t_stormCrit: 'Charged Edge',
  t_lastStand: 'Last Stand', t_thornsArmor: 'Barbed Plate', t_armorSkill: 'Shell Resonance', t_spiritSkill: 'Spirit Channel', t_critSpeed: 'Keen Tempo',
  t_stalkMove: 'Stalker’s Stride', t_attrFocus: 'Mastery', t_execute: 'Finishing Tide', t_riposteCrit: 'Riposte Edge',
}
const tenet = (id: string, side: AffixSide, kind: AffixKind, scale: number, slots: readonly Slot[], firstTier: number, weight: number): AffixFamilyDef =>
  ({ id, side, kind, scale, slots, firstTier, weight, minIlvl: TIER_GATE[firstTier - 1], tags: ['ten'], group: 'tenet', label: TENET_NAME[id] })
const tp = (id: string, side: AffixSide, kind: AffixKind, scale: number, slots: readonly Slot[], firstTier: number, weight: number, proc: AffixProcTemplate): AffixFamilyDef =>
  ({ ...tenet(id, side, kind, scale, slots, firstTier, weight), proc })
const tb = (id: string, side: AffixSide, scale: number, slots: readonly Slot[], firstTier: number, weight: number, bridge: AffixBridge): AffixFamilyDef =>
  ({ ...tenet(id, side, 'bridge', scale, slots, firstTier, weight), bridge })
const ts = (id: string, side: AffixSide, kind: AffixKind, scale: number, slots: readonly Slot[], firstTier: number, weight: number, stat: StatKey): AffixFamilyDef =>
  ({ ...tenet(id, side, kind, scale, slots, firstTier, weight), stat })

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

  // 0.24 (spec 3.4): ten new families. dmgMore is never one of them: it comes only from Ember lines, Awakenings, sets and the board.
  u('life', P, 'flatLife', 1.0, ['helm', 'chest', 'legs', 'boots', 'gloves', 'offhand']),
  u('skillCrit', S, 'pct', 0.6, WPN_OFF),
  u('areaInc', P, 'pct', 1.0, [...WPN_OFF, 'helm']), // spec 3.4 lists the helm too
  u('dodgeWindow', S, 'pct', 0.7, ['gloves', 'legs', 'boots']),
  u('spiritRegen', S, 'pct', 1.0, ['helm', 'chest', 'offhand', ...JEW]),
  c('dmgInc', 'vsMarked', P, 1.6, WPN_OFF),
  c('critDamage', 'vsMarked', S, 2.6, ['weapon', 'amulet']),
  c('skillDmg', 'vsBoss', S, 1.8, ['weapon', 'offhand', 'amulet']),
  { id: 'armor_guarding', side: P, kind: 'flatArmor', scale: 1.5, slots: ['offhand', 'chest', 'legs'], stat: 'armor', when: 'guarding' },
  { id: 'thorns_afterHurt', side: S, kind: 'flatKill', scale: 2.0, slots: ['chest', 'legs', 'boots'], stat: 'thorns', when: 'afterHurt' },

  // 0.24 (spec 3.5): fourteen tenets, behaviour affixes. The proc and bridge templates are read by stats.ts.
  tp('t_killBurst', S, 'chance', 1.0, ['weapon', 'gloves', 'boots', ...RINGS], 2, 50, { on: 'kill', effect: 'nova', roll: 'chance', fixed: 60 }),
  tp('t_critSurge', S, 'chance', 0.9, ['weapon', 'gloves', 'amulet'], 2, 50, { on: 'crit', effect: 'haste', roll: 'chance', fixed: 10, cooldown: 4 }),
  tp('t_parryStun', S, 'tenths', 0.7, ['offhand', 'gloves', 'helm'], 2, 50, { on: 'parry', effect: 'stun', roll: 'value', fixed: 0, cooldown: 2 }),
  tp('t_parryHeal', P, 'smallPct', 1.0, ['offhand', 'weapon', 'helm', 'chest'], 2, 60, { on: 'parry', effect: 'heal', roll: 'value', fixed: 0, cooldown: 1 }),
  tp('t_stormCrit', S, 'flatKill', 0.6, ['weapon', 'gloves', ...RINGS, 'amulet'], 1, 60, { on: 'crit', effect: 'storm', roll: 'value', fixed: 0, cooldown: 0.5 }),
  tp('t_lastStand', S, 'smallPct', 2.0, ['helm', 'chest'], 3, 40, { on: 'lowLife', effect: 'heal', roll: 'value', fixed: 0, cooldown: 20 }),
  tb('t_thornsArmor', P, 1.0, ['offhand', 'chest', 'helm'], 1, 60, { from: 'armor', per: 100, to: 'thorns' }),
  tb('t_armorSkill', P, 1.5, ['chest', 'offhand', 'helm'], 2, 50, { from: 'armor', per: 400, to: 'skillDmg' }),
  tb('t_spiritSkill', P, 2.0, ['helm', 'amulet', ...RINGS], 1, 60, { from: 'spirit', per: 50, to: 'skillDmg' }),
  tb('t_critSpeed', S, 0.6, ['gloves', 'boots'], 2, 50, { from: 'critChance', per: 10, to: 'attackSpeed' }),
  tb('t_stalkMove', P, 1.0, ['boots', 'legs'], 1, 60, { from: 'moveSpeed', per: 10, to: 'dmgInc' }),
  tb('t_attrFocus', P, 0.35, ['helm', 'chest', 'amulet', ...RINGS], 1, 60, { from: 'topAttr', per: 10, to: 'dmgInc' }),
  ts('t_execute', P, 'exec', 1.0, ['weapon', 'gloves', ...RINGS], 2, 40, 'execute'),
  ts('t_riposteCrit', P, 'chance', 2.0, ['weapon', 'gloves', ...RINGS], 2, 50, 'riposteCrit'),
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
  life: [110, 1, ['def']], skillCrit: [70, 6, ['off', 'spd']], areaInc: [70, 6, ['off']], dodgeWindow: [60, 12, ['def', 'spd']], spiritRegen: [80, 1, ['res']],
}
// Conditional families: weight 55, tags by what the stat does. Item level gates by family id.
const COND_TAG: Readonly<Partial<Record<StatKey, readonly AffixTag[]>>> = {
  dmgInc: ['off'], critChance: ['off'], critDamage: ['off'], skillDmg: ['off'], poiseDmg: ['off'],
  dmgRed: ['def'], blockMit: ['def'], armorInc: ['def'], healInc: ['def'],
  moveSpeed: ['spd'], staminaRegen: ['spd'], attackSpeed: ['spd'], cooldownRed: ['spd'], armor: ['def'], thorns: ['def'],
}
const COND_MIN_ILVL: Readonly<Record<string, number>> = {
  dmgInc_vsElite: 6, skillDmg_vsElite: 6, dmgInc_vsBoss: 12, critDamage_vsBoss: 12,
  dmgInc_stormReady: 20, skillDmg_stormReady: 20, attackSpeed_afterParry: 20, cooldownRed_afterSkill: 20,
  dmgInc_vsMarked: 12, critDamage_vsMarked: 20, skillDmg_vsBoss: 20, armor_guarding: 12, thorns_afterHurt: 20,
}
// A foe's faction is not something the player causes in a fight: one of these is nearly always on and the other nearly dead
export const RETIRED_FAMILIES: readonly string[] = ['dmgInc_vsBeast', 'dmgInc_vsInvader']
// A conditional is `${stat}_${when}`.
function groupOf(f: AffixFamilyDef): AffixGroup | undefined {
  if (['might', 'grace', 'lore', 'resolve'].includes(f.id)) return 'attr'
  if (f.group) return f.group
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
  const tags = f.stat ? COND_TAG[f.stat] : undefined
  return { ...f, weight, ...(minIlvl ? { minIlvl } : {}), ...(tags ? { tags } : {}), ...(group ? { group } : {}), ...(retired ? { retired: true as const } : {}) }
}
