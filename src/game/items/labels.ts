// Display text for stats, conditions and procs (0.19 Armory). Pure, no React: the tooltip, the stat sheet and the checks read it.
import { BUFF_SECONDS } from './procs'
import { ATTR_KEYS } from './types'
import type { AffixFamilyDef, CondId, EffectId, EventId, Proc, StatKey, StatMod } from './types'

// Flat stats read as points; every other stat is a percent.
export const FLAT_STATS: ReadonlySet<StatKey> = new Set<StatKey>([
  'spirit', 'stamina', 'lifeOnHit', 'might', 'grace', 'lore', 'resolve', 'armor', 'lifeOnKill', 'spiritOnKill', 'staminaOnKill', 'thorns', 'life',
])
export const STAT_LABEL: Record<StatKey, string> = {
  dmgInc: 'damage',
  critChance: 'critical chance',
  critDamage: 'critical damage',
  attackSpeed: 'attack speed',
  parryWindow: 'parry window',
  riposteDmg: 'riposte damage',
  blockMit: 'block mitigation',
  dmgRed: 'damage reduction',
  lifeInc: 'maximum life',
  spirit: 'spirit',
  stamina: 'stamina',
  moveSpeed: 'move speed',
  staminaRegen: 'stamina regeneration',
  staminaCostRed: 'stamina cost reduction',
  spiritCostRed: 'spirit cost reduction',
  lifeOnHit: 'life on hit',
  lifeRegen: 'life regeneration',
  goldFind: 'gold found',
  magicFind: 'magic find',
  xpGain: 'experience gained',
  stormGain: 'storm gain',
  might: 'Might',
  grace: 'Grace',
  lore: 'Lore',
  resolve: 'Resolve',
  armor: 'armor',
  armorInc: 'armor',
  skillDmg: 'tide skill damage',
  poiseDmg: 'poise damage',
  lifeOnKill: 'life on kill',
  spiritOnKill: 'spirit on kill',
  staminaOnKill: 'stamina on kill',
  healInc: 'healing received',
  thorns: 'thorns',
  shieldDur: 'tide shield duration',
  offeringGain: 'Offering gained',
  cooldownRed: 'tide skill cooldown reduction',
  dmgMore: 'damage',
  skillCrit: 'tide skill critical chance',
  areaInc: 'area of tide skills',
  dodgeWindow: 'dodge window',
  life: 'life',
  spiritRegen: 'spirit regeneration',
  execute: 'execute threshold',
  riposteCrit: 'riposte critical chance',
}
// One-line meaning of each stat for the stat sheet.
export const STAT_HELP: Partial<Record<StatKey, string>> = {
  might: 'Each point: +1 armor and +0.05% poise damage. Main attribute of the Macana and the Toledo Sabre.',
  grace: 'Each point: +0.02% critical chance and +0.04% parry window. Main attribute of the Azagaya, the Guayacán Bow and the Pedernal.',
  lore: 'Each point: +0.2 spirit and +0.15% tide skill damage. Main attribute of the Tidecall Staff and the Sunfire Atlatl.',
  resolve: 'Each point: +0.1% maximum life and +0.15% healing received.',
  armor: 'Reduces every hit you take on land. Its share falls as the area level rises; at most 50%.',
  poiseDmg: 'Foes stagger sooner.',
  thorns: 'Damage returned to a foe that hits you in melee.',
  offeringGain: 'Rite glyphs fill their word faster.',
  dmgMore: 'Multiplies your strike damage. Only the best source of each kind counts, and the product stops at x3.',
  skillCrit: 'Critical chance of Sunburst and Storm hits. Half of your critical chance counts as well.',
  areaInc: 'Wider reach for the surge and a larger burst radius for tide skills.',
  dodgeWindow: 'The dodge keeps you clear of harm for longer.',
  life: 'Flat life, added before the maximum life percentage.',
  spiritRegen: 'Spirit comes back faster.',
  execute: 'A strike finishes a foot foe below this share of its life; elites at half of it; bosses never.',
  riposteCrit: 'Added critical chance on ripostes.',
}
// How a condition reads after a modifier: "+12% damage against elites".
export const COND_LABEL: Record<CondId, string> = {
  healthy: 'while above 80% life',
  wounded: 'while below 35% life',
  guarding: 'while guarding',
  fullStamina: 'at full stamina',
  stormReady: 'while the storm is ready',
  shielded: 'while tide-shielded',
  sailing: 'while sailing',
  afterParry: 'for 4 s after a parry',
  afterDodge: 'for 4 s after a dodge',
  afterKill: 'for 4 s after a kill',
  afterSkill: 'for 4 s after a tide skill',
  afterHurt: 'for 4 s after being hit',
  vsStaggered: 'against staggered foes',
  vsElite: 'against elites',
  vsBoss: 'against bosses',
  vsBeast: 'against beasts',
  vsInvader: 'against invaders',
  vsHealthy: 'against foes above 80% life',
  vsWounded: 'against foes below 35% life',
  rear: 'from behind',
  near: 'against foes within 3 m',
  far: 'against foes beyond 8 m',
  vsMarked: 'against marked foes',
  school0: 'with a Tidecall Staff',
  school1: 'with a Macana',
  school2: 'with an Azagaya',
  school3: 'with a Guayacán Bow',
  school4: 'with a Pedernal',
  school5: 'with a Sunfire Atlatl',
  school6: 'with a Toledo Sabre',
}
export const EVENT_LABEL: Record<EventId, string> = {
  hit: 'On hit',
  crit: 'On critical hit',
  kill: 'On kill',
  eliteKill: 'On killing an elite or boss',
  parry: 'On parry',
  riposte: 'On riposte',
  dodge: 'On dodge',
  block: 'On block',
  hurt: 'When hit',
  stagger: 'On staggering a foe',
  takedown: 'On takedown',
  skill: 'On using a tide skill',
  storm: 'On calling the storm',
  heavy: 'On heavy strike',
  lowLife: 'On falling below 35% life',
  tick: 'Every second in a fight',
}
const num = (v: number) => String(Math.round(v * 100) / 100)
export function effectText(effect: EffectId, value: number): string {
  const v = num(value)
  const map: Record<EffectId, string> = {
    heal: `heal ${v}% of maximum life`,
    spirit: `gain ${v} spirit`,
    stamina: `gain ${v} stamina`,
    storm: `gain ${v} storm`,
    shield: `raise a tide shield for ${v} s`,
    nova: `a tide burst deals ${v}% of the strike to foes within 5 m`,
    chain: `the strike leaps to another foe for ${v}%`,
    stun: `stagger foes within 4 m for ${v} s`,
    haste: `+${v}% move and attack speed for ${BUFF_SECONDS} s`,
    fury: `+${v}% damage for ${BUFF_SECONDS} s`,
    focus: `+${v}% critical chance for ${BUFF_SECONDS} s`,
    ward: `+${v}% damage reduction for ${BUFF_SECONDS} s`,
    offering: `gain ${v} Offering`,
    gold: `find ${v} gold`,
  }
  return map[effect]
}
export function procText(p: Proc): string {
  const chance = p.chance !== undefined && p.chance < 1 ? ` (${num(p.chance * 100)}% chance)` : ''
  const cd = p.cooldown ? ` (${num(p.cooldown)} s cooldown)` : ''
  return `${EVENT_LABEL[p.on]}${chance}: ${effectText(p.effect, p.value)}${cd}.`
}
// One decimal on a stat line (two only when one would read as 0); attributes are whole points (stats.ts itemMods).
export function statText(stat: StatKey, value: number): string {
  const sign = value >= 0 ? '+' : ''
  const v = (ATTR_KEYS as readonly string[]).includes(stat) ? Math.round(value) : Math.round(value * 10) / 10 || num(value)
  return `${sign}${v}${FLAT_STATS.has(stat) ? '' : '%'} ${STAT_LABEL[stat]}`
}
// A more entry reads "+12% more damage"; a plain one is the stat line.
export const modText = (m: StatMod): string =>
  (m.more ? `${m.value >= 0 ? '+' : ''}${num(m.value)}% ${m.value >= 0 ? 'more' : 'less'} damage` : statText(m.stat, m.value)) + (m.when ? ` ${COND_LABEL[m.when]}` : '')

// The line of one rolled affix. A tenet has no stat of its own: a proc reads as its event line, a bridge as "+N% x per M y".
const BRIDGE_UNIT: Readonly<Record<string, string>> = { armor: 'armor', spirit: 'spirit', critChance: '% critical chance', moveSpeed: '% move speed', topAttr: 'points of your highest attribute' }
export function familyText(fam: AffixFamilyDef, value: number): string {
  if (fam.proc) {
    const t = fam.proc
    const v = fam.kind === 'tenths' ? value / 10 : value
    const p: Proc = t.roll === 'chance' ? { on: t.on, effect: t.effect, value: t.fixed, chance: value / 100, cooldown: t.cooldown } : { on: t.on, effect: t.effect, value: v, cooldown: t.cooldown }
    return procText(p)
  }
  if (fam.bridge) {
    const b = fam.bridge
    return `+${num(value)} ${STAT_LABEL[b.to]} for every ${b.per} ${BRIDGE_UNIT[b.from] ?? STAT_LABEL[b.from as StatKey]}`
  }
  return fam.stat ? modText({ stat: fam.stat, value, ...(fam.when ? { when: fam.when } : {}) }) : fam.id
}
// Fill an aspect or unique sentence: {0} {1} ... become the numbers.
export const fillText = (text: string, values: readonly number[]): string => text.replace(/\{(\d+)\}/g, (_, i) => num(values[Number(i)] ?? 0))
