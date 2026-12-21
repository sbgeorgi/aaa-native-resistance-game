// Skills (ITEMIZATION_SPEC 6): the Currents board, one variation per skill and the support-gem seats.
// Nodes 0-16 are the sunstone Tide Path (catalog.tidePath, journey.tidePath); 17-63 are bought with path points (journey.currents).
// Pure: stats.ts folds the node mods, combat.ts reads the node ids and resolveSeat.
import { tidePath } from './catalog'
import { GEM_BY_ID } from './items/data'
import type { CondId, GemKind, JourneyLike, Proc, SkillId, SkillSeat, StatKey, StatMod } from './items/types'
import { pathPointsTotal } from './progression'

export type { SkillId, SkillSeat } from './items/types'
export type CurrentId = 'Wave' | 'Sun' | 'Storm' | 'Sea'
// power and radius are factors on the skill's own numbers; heal is a fraction of max life; crit is added skill crit;
// shield is extra seconds of tide shield; dmgMore joins the more layer (class skill); echo is the power of one extra hit.
export interface SkillMod { power?: number; radius?: number; cdMult?: number; heal?: number; crit?: number; shield?: number; dmgMore?: number; echo?: number; extra?: string }
export interface SkillVariation { skill: SkillId; index: 0 | 1 | 2; name: string; unlockLevel: 1 | 14 | 24; mod: SkillMod; text: string }
export interface BoardNode {
  id: number
  current: CurrentId
  name: string
  cost: 1 | 2 | 3
  pool: 'stones' | 'path'
  req: readonly number[]
  gate?: string                    // journey flag that opens the Current
  excl?: number
  keystone?: boolean
  mods?: readonly StatMod[]
  proc?: Proc
  skill?: { skill: SkillId; mod: SkillMod }
  text: string
}
export type Ok = { ok: true } | { ok: false; reason: string }
const fail = (reason: string): Ok => ({ ok: false, reason })

export const CURRENTS: readonly CurrentId[] = ['Wave', 'Sun', 'Storm', 'Sea']
// The sunstone nodes of each Current are shown under these names.
export const FOUNDATIONS: Readonly<Record<CurrentId, string>> = { Wave: 'The Tide', Sun: 'The Noon', Storm: 'The Squall', Sea: 'The Reef' }
export const CURRENT_GATE: Readonly<Partial<Record<CurrentId, string>>> = { Storm: 'spirit_ray', Sea: 'ship_caravel' }
export const SKILL_GATE: Readonly<Partial<Record<SkillId, string>>> = { sunburst: 'court_aroa', call: 'council_three', storm: 'herald_pact', vision: 'p_tideborn' }

const m = (stat: StatKey, value: number, when?: CondId): StatMod => (when ? { stat, value, when } : { stat, value })
type Extra = Partial<Pick<BoardNode, 'excl' | 'keystone' | 'mods' | 'proc' | 'skill'>>
const node = (current: CurrentId) => (id: number, name: string, cost: 1 | 2 | 3, req: number[], text: string, extra: Extra): BoardNode =>
  ({ id, current, name, cost, pool: 'path', req, gate: CURRENT_GATE[current], text, ...extra })
const wave = node('Wave'), sun = node('Sun'), storm = node('Storm'), sea = node('Sea')

const stoneCurrent = (n: number): CurrentId => (n < 5 ? 'Wave' : n < 10 ? 'Sun' : n < 14 ? 'Storm' : 'Sea')
const STONES: BoardNode[] = tidePath.map(([name, text, cost], n) => {
  const current = stoneCurrent(n)
  return { id: n, current, name, cost: cost as 1 | 2 | 3, pool: 'stones', req: [0, 5, 10, 14].includes(n) ? [] : [n - 1], gate: CURRENT_GATE[current], text }
})

export const BOARD: readonly BoardNode[] = [
  ...STONES,
  wave(17, 'Salt Edge', 1, [], '+8% stagger build-up.', { mods: [m('poiseDmg', 8)] }),
  wave(18, 'Shoal Rhythm', 1, [], '+3% attack speed.', { mods: [m('attackSpeed', 3)] }),
  wave(19, 'Rolling Swell', 2, [17], '+10% skill damage.', { mods: [m('skillDmg', 10)] }),
  wave(20, 'Tow Line', 2, [1], '+12% damage to staggered foes.', { mods: [m('dmgInc', 12, 'vsStaggered')] }),
  wave(21, 'Backwash', 1, [3], '+10% move speed after a skill.', { mods: [m('moveSpeed', 10, 'afterSkill')] }),
  wave(22, 'Reef Break', 2, [4, 19], 'The Breaker impact adds 25 stagger to foes within 3 m.', { skill: { skill: 'surge', mod: { extra: 'reef_break' } } }),
  wave(23, 'Ebb Guard', 2, [18], '+6% parry window, +4% damage reduction while guarding.', { mods: [m('parryWindow', 6), m('dmgRed', 4, 'guarding')] }),
  wave(24, 'Spindrift', 1, [18], '+2% critical chance.', { mods: [m('critChance', 2)] }),
  wave(25, 'Long Reach', 2, [], '+15% skill area.', { mods: [m('areaInc', 15)] }),
  wave(26, "Breaker's Tally", 3, [22], 'On stagger: fury 12%.', { keystone: true, excl: 27, proc: { on: 'stagger', effect: 'fury', value: 12 } }),
  wave(27, 'Slack Water', 3, [22], 'On parry: 1.5 s tide shield. +40% riposte damage after a parry.', { keystone: true, excl: 26, proc: { on: 'parry', effect: 'shield', value: 1.5 }, mods: [m('riposteDmg', 40, 'afterParry')] }),

  sun(28, 'Dawn Kindling', 1, [], '+12 spirit.', { mods: [m('spirit', 12)] }),
  sun(29, 'Long Shadow', 1, [], '+10% critical damage.', { mods: [m('critDamage', 10)] }),
  sun(30, 'Burning Noon', 2, [6], '+20% skill damage after a skill.', { mods: [m('skillDmg', 20, 'afterSkill')] }),
  sun(31, 'Glare', 2, [6], '+4% critical chance against staggered foes.', { mods: [m('critChance', 4, 'vsStaggered')] }),
  sun(32, 'Amber Hour', 1, [7], '+10% stamina regeneration.', { mods: [m('staminaRegen', 10)] }),
  sun(33, 'Sun Wheel', 2, [8], '+20% skill area.', { mods: [m('areaInc', 20)] }),
  sun(34, 'Kindled Resolve', 2, [28], '+3 spirit on kill.', { mods: [m('spiritOnKill', 3)] }),
  sun(35, 'Heliacal Rise', 2, [9], '+8% cooldown reduction.', { mods: [m('cooldownRed', 8)] }),
  sun(36, 'Bright Wake', 1, [29], '+4% skill critical chance.', { mods: [m('skillCrit', 4)] }),
  sun(37, 'Zenith', 3, [30, 35], 'Sunburst deals 45% more damage; its cooldown is 25% longer.', { keystone: true, excl: 38, skill: { skill: 'sunburst', mod: { dmgMore: 45, cdMult: 1.25 } } }),
  sun(38, 'Even Light', 3, [30, 35], 'Sunburst fires twice at 60% power, 0.4 s apart.', { keystone: true, excl: 37, skill: { skill: 'sunburst', mod: { power: 0.6, extra: 'even_light' } } }),

  storm(39, 'Static Hair', 1, [], '+8% storm gain.', { mods: [m('stormGain', 8)] }),
  storm(40, 'Charge Seeker', 1, [11], '+4% critical chance after a dodge.', { mods: [m('critChance', 4, 'afterDodge')] }),
  storm(41, 'Low Thunder', 2, [11], '+12% storm gain.', { mods: [m('stormGain', 12)] }),
  storm(42, 'Conduction', 2, [10], '+10% skill damage.', { mods: [m('skillDmg', 10)] }),
  storm(43, 'Hushed Air', 1, [13], '+6% dodge window.', { mods: [m('dodgeWindow', 6)] }),
  storm(44, 'Thunderhead', 2, [12], 'The lightning parry pulse hits 40% harder and stuns for 0.6 s.', { skill: { skill: 'storm', mod: { extra: 'thunderhead' } } }),
  storm(45, 'Leaping Fork', 2, [42], 'The storm chain reaches one more foe.', { skill: { skill: 'storm', mod: { extra: 'leaping_fork' } } }),
  storm(46, 'Ozone', 1, [39], '+5% cooldown reduction.', { mods: [m('cooldownRed', 5)] }),
  storm(47, 'Squall Line', 2, [41], '+10% damage while the storm is ready.', { mods: [m('dmgInc', 10, 'stormReady')] }),
  storm(48, 'Tempered Sky', 2, [44], '+6% damage reduction after a skill.', { mods: [m('dmgRed', 6, 'afterSkill')] }),
  storm(49, 'Eye of the Hurricane', 3, [44, 47], 'The Storm costs 60 meter and deals 25% less damage.', { keystone: true, excl: 50, skill: { skill: 'storm', mod: { dmgMore: -25, extra: 'hurricane' } } }),
  storm(50, 'Gathering Dark', 3, [44, 47], 'The meter overfills by up to 100; the cast deals 1% more base damage per point.', { keystone: true, excl: 49, skill: { skill: 'storm', mod: { extra: 'gathering_dark' } } }),

  sea(51, 'Fair Wind', 1, [], '+10% move speed while sailing.', { mods: [m('moveSpeed', 10, 'sailing')] }),
  sea(52, 'Barnacle Hide', 1, [], '+40 armor.', { mods: [m('armor', 40)] }),
  sea(53, 'Deep Lungs', 1, [15], '+15 stamina.', { mods: [m('stamina', 15)] }),
  sea(54, 'Gunwale Drill', 2, [51], '+25% damage while sailing.', { mods: [m('dmgInc', 25, 'sailing')] }),
  sea(55, 'Tidal Mending', 2, [16], '+25% life regeneration.', { mods: [m('lifeRegen', 25)] }),
  sea(56, 'Hold Fast', 2, [52], '+8% damage reduction while wounded.', { mods: [m('dmgRed', 8, 'wounded')] }),
  sea(57, 'Provisioner', 1, [53], '+10% healing received.', { mods: [m('healInc', 10)] }),
  sea(58, 'Reef Scavenger', 1, [15], '+4% magic find.', { mods: [m('magicFind', 4)] }),
  sea(59, 'Reed Medicine', 2, [55], '+4 life on kill.', { mods: [m('lifeOnKill', 4)] }),
  sea(60, 'Broad Beam', 2, [54], '+3 stamina on kill.', { mods: [m('staminaOnKill', 3)] }),
  sea(61, "Salvor's Eye", 2, [58], '+6% magic find.', { mods: [m('magicFind', 6)] }),
  sea(62, 'Anchor in the Storm', 3, [56, 59], '+40% armor, -8% move speed.', { keystone: true, excl: 63, mods: [m('armorInc', 40), m('moveSpeed', -8)] }),
  sea(63, 'Open Water', 3, [56, 59], '+12% move speed, +15% dodge window, -25% armor.', { keystone: true, excl: 62, mods: [m('moveSpeed', 12), m('dodgeWindow', 15), m('armorInc', -25)] }),
]

// ---------- variations: index 0 is free, 1 and 2 open at level 14 and 24 and cost one path point each ----------
export const SEATED_SKILLS = ['sunburst', 'call', 'storm', 'vision'] as const
export const VARIATION_LEVEL = [1, 14, 24] as const
export const VARIATION_COST = 1
const vary = (skill: SkillId, rows: [string, SkillMod, string][]): SkillVariation[] =>
  rows.map(([name, mod, text], i) => ({ skill, index: i as 0 | 1 | 2, name, unlockLevel: VARIATION_LEVEL[i], mod, text }))
export const VARIATIONS: readonly SkillVariation[] = [
  ...vary('sunburst', [
    ['Noon Ring', { radius: 1.4, power: 0.85 }, 'A wider ring: radius x1.4, damage x0.85.'],
    ['Pillar', { power: 1.45, extra: 'pillar' }, 'A 70 degree pillar of light, 20 m long, damage x1.45.'],
    ['Afterglow', { power: 0.8, extra: 'afterglow' }, 'Hits at x0.8, then pulses three times at 25%, one second apart.'],
  ]),
  ...vary('call', [
    ['Deep Breath', { heal: 0.25, extra: 'deep_breath' }, 'Heals 25% and wards 15%.'],
    ['Rallying Conch', { heal: 0.2, extra: 'rally' }, 'Heals 20%, hastens 15% and refills stamina.'],
    ['Spring Tide', { heal: 0.45, cdMult: 18 / 14, extra: 'spring' }, 'Heals 45% over 6 s; cooldown 18 s.'],
  ]),
  ...vary('storm', [
    ['Squall', { power: 1.5, radius: 28 / 42 }, 'A tight squall: radius 28 m, damage x1.5.'],
    ['Forked', { power: 0.45, extra: 'forked' }, 'Strikes the 5 nearest foes 3 times each at 45%.'],
    ['Calm Within', { extra: 'calm' }, 'Keeps 25 meter and wards 10%.'],
  ]),
  ...vary('vision', [
    ['Hawk Sense', { extra: 'hawk' }, '+15% damage against marked foes.'],
    ['Clear Sight', { extra: 'clear' }, 'Focus 8% for 5 s.'],
    ['Far Seeing', { extra: 'far_seeing' }, 'Also shows loot on the ground within 40 m in its rarity colour.'],
  ]),
]

// ---------- supports: an ordinary gem moved from the inventory into a seat ----------
export const SUPPORT_GRADE = [0.4, 0.55, 0.7, 0.85, 1] as const // share of the grade 5 value
export const SEAT_SLOT_LEVEL = [1, 20] as const
export const SUPPORTS: Readonly<Record<GemKind, { name: string; skills: readonly SkillId[]; mod: (k: number) => SkillMod; text: string }>> = {
  jade: { name: 'Mending', skills: ['sunburst', 'storm'], mod: (k) => ({ heal: 0.015 * k }), text: 'Skill hits heal up to 1.5% of max life, once a second.' },
  pearl: { name: 'Echo', skills: ['sunburst', 'call', 'storm'], mod: (k) => ({ echo: 0.35 * k }), text: 'One extra hit 0.6 s later at up to 35% power.' },
  amber: { name: 'Bulwark', skills: SEATED_SKILLS, mod: (k) => ({ shield: k }), text: 'Casting grants up to 1 s of tide shield.' },
  obsidian: { name: 'Keen', skills: ['sunburst', 'storm'], mod: (k) => ({ crit: 12 * k }), text: 'Up to +12% skill critical chance.' },
  coral: { name: 'Quicken', skills: SEATED_SKILLS, mod: (k) => ({ cdMult: 1 - 0.14 * k }), text: 'Up to 14% shorter cooldown.' },
  larimar: { name: 'Widen', skills: ['sunburst', 'storm', 'vision'], mod: (k) => ({ radius: 1 + 0.22 * k }), text: 'Up to +22% area.' },
  guanin: { name: 'Gilded', skills: ['sunburst', 'storm'], mod: (k) => ({ dmgMore: 12 * k, cdMult: 1.1 }), text: 'Up to 12% more damage; cooldown 10% longer.' },
}
// null: not a gem, or a gem that does nothing for this skill (it cannot be seated there).
export function supportMod(gemId: string, skill: SkillId): SkillMod | null {
  const gem = GEM_BY_ID[gemId]
  if (!gem) return null
  const s = SUPPORTS[gem.kind]
  return s.skills.includes(skill) ? s.mod(SUPPORT_GRADE[gem.grade - 1]) : null
}

// ---------- ownership and points ----------
type Owner = { tidePath: number[]; currents?: number[] }
export const ownsNode = (j: Owner, id: number): boolean => (BOARD[id]?.pool === 'stones' ? j.tidePath : (j.currents ?? [])).includes(id)
export const freshSeat = (): SkillSeat => ({ v: 0, own: [], sup: [null, null] })
export function pathPointsSpent(j: Pick<JourneyLike, 'currents' | 'seats'>): number {
  const nodes = (j.currents ?? []).reduce((n, id) => n + (BOARD[id]?.cost ?? 0), 0)
  return Object.values(j.seats ?? {}).reduce((n, s) => n + s.own.length * VARIATION_COST, nodes)
}
export const pathPointsLeft = (j: Pick<JourneyLike, 'currents' | 'seats' | 'level'>): number => pathPointsTotal(j.level) - pathPointsSpent(j)
const bump = (j: { gearVersion?: number }) => { j.gearVersion = (j.gearVersion ?? 0) + 1 } // the stat memo reads gearVersion

type Holder = JourneyLike & Owner & { flags?: string[]; gearVersion?: number }
// Why a path node cannot be taken now; '' when it can. The board screen shows this under the node.
export function nodeBlock(j: Holder, id: number): string {
  const n = BOARD[id]
  if (!n) return 'no such node'
  if (ownsNode(j, id)) return 'already learned'
  if (n.pool === 'stones') return 'bought with sunstones on the Tide Path'
  if (n.gate && !j.flags?.includes(n.gate)) return n.current === 'Storm' ? 'Find the Laughing Ray' : 'Claim the Free Tide'
  if (n.excl !== undefined && ownsNode(j, n.excl)) return `excluded by ${BOARD[n.excl].name}`
  const missing = n.req.find((r) => !ownsNode(j, r))
  if (missing !== undefined) return `needs ${BOARD[missing].name}`
  if (pathPointsLeft(j) < n.cost) return 'not enough path points'
  return ''
}
export function allocateNode(j: Holder, id: number): Ok {
  const reason = nodeBlock(j, id)
  if (reason) return fail(reason)
  j.currents = [...(j.currents ?? []), id]
  bump(j)
  return { ok: true }
}

// Picks a variation; an unowned one is bought first. Swapping between owned ones is free (the screen limits it to camp).
export function chooseVariation(j: Holder, skill: SkillId, index: 0 | 1 | 2): Ok {
  const v = VARIATIONS.find((x) => x.skill === skill && x.index === index)
  if (!v) return fail('no such variation')
  if (!j.flags?.includes(SKILL_GATE[skill] as string)) return fail('skill not learned yet')
  const seat = j.seats?.[skill] ?? freshSeat()
  if (index && !seat.own.includes(index as 1 | 2)) {
    if (j.level < v.unlockLevel) return fail(`opens at level ${v.unlockLevel}`)
    if (pathPointsLeft(j) < VARIATION_COST) return fail('not enough path points')
    seat.own = [...seat.own, index as 1 | 2]
  }
  seat.v = index
  j.seats = { ...j.seats, [skill]: seat }
  return { ok: true }
}

// Camp or Forge bench only (the screen's rule). Clears the path nodes and variation ownership, never the sunstone nodes or seated gems.
export const respecPrice = (level: number): number => (level < 20 ? 0 : 20 * level)
export function respecCurrents(j: Holder & { gold: number }): Ok {
  if (!pathPointsSpent(j)) return fail('nothing to refund')
  const cost = respecPrice(j.level)
  if (j.gold < cost) return fail('not enough guanín')
  j.gold -= cost
  j.currents = []
  for (const seat of Object.values(j.seats ?? {})) Object.assign(seat, { v: 0, own: [] })
  bump(j)
  return { ok: true }
}

// Moves a gem between the inventory and a seat (gemId null takes it out), so it is never in both.
export function seatGem(j: JourneyLike, skill: SkillId, slot: 0 | 1, gemId: string | null): Ok {
  if (!(SEATED_SKILLS as readonly SkillId[]).includes(skill)) return fail('this skill takes no supports')
  if (j.level < SEAT_SLOT_LEVEL[slot]) return fail(`the second seat opens at level ${SEAT_SLOT_LEVEL[slot]}`)
  const seat = j.seats?.[skill] ?? freshSeat()
  const out = seat.sup[slot]
  if (gemId) {
    if (!supportMod(gemId, skill)) return fail('this gem does nothing for this skill')
    const other = seat.sup[slot ? 0 : 1]
    if (other && GEM_BY_ID[other].kind === GEM_BY_ID[gemId].kind) return fail('one gem of a kind per seat')
    if (out === gemId) return fail('already seated')
    if (!(j.inventory[gemId] > 0)) return fail('you have no such gem')
    j.inventory[gemId]--
  } else if (!out) return fail('the seat is empty')
  if (out) j.inventory[out] = Math.min(9999, (j.inventory[out] ?? 0) + 1) // validJourney quarantines a count above 9999
  seat.sup = slot ? [seat.sup[0], gemId] : [gemId, seat.sup[1]]
  j.seats = { ...j.seats, [skill]: seat }
  return { ok: true }
}

// The skill as it is cast: the chosen variation, the seated supports and the owned nodes folded together.
// A node's dmgMore is not here: stats.ts puts it into the more layer under class board.
export function resolveSeat(j: Pick<JourneyLike, 'seats' | 'level' | 'currents'> & { tidePath: number[] }, skill: SkillId): SkillMod {
  const out: SkillMod = {}
  const fold = (x: SkillMod) => {
    for (const k of ['power', 'radius', 'cdMult', 'echo'] as const) if (x[k] !== undefined) out[k] = k === 'echo' ? x[k] : (out[k] ?? 1) * (x[k] as number)
    for (const k of ['heal', 'crit', 'shield', 'dmgMore'] as const) if (x[k] !== undefined) out[k] = (out[k] ?? 0) + (x[k] as number)
    if (x.extra) out.extra ??= x.extra
  }
  const seat = j.seats?.[skill] ?? freshSeat()
  const variation = VARIATIONS.find((v) => v.skill === skill && v.index === seat.v)
  if (variation) fold(variation.mod)
  seat.sup.forEach((gem, i) => {
    const mod = gem && j.level >= SEAT_SLOT_LEVEL[i] ? supportMod(gem, skill) : null
    if (mod) fold(mod)
  })
  for (const n of BOARD) if (n.skill?.skill === skill && ownsNode(j, n.id)) fold({ ...n.skill.mod, dmgMore: undefined, extra: undefined })
  return out
}
