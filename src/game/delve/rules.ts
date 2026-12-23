import { storyLevel, type Journey } from '../journey'
import { hash32, mulberry32 } from '../items/craft'
import type { ProcSource } from '../items/stats'
import type { Proc, StatMod } from '../items/types'
import type { DelveSave, Run } from './view'

// The rules of a temple run: omens, boons, the hoard and the bounds of the save. Numbers only; the Director applies them.

export const MAX_DEPTH = 9
export const MAX_AL = 70
export const MAX_CHOSEN_OMENS = 3
export const MAX_BOONS = 12

/** Multipliers on the floor (1 = untouched); volatile and champions apply to every foe / pack */
export type OmenFx = { light: number; fog: number; pack: number; hp: number; power: number; trapPeriod: number; volatile: boolean; champions: boolean }
export type Omen = { id: string; name: string; text: string; B: number; fx: Partial<OmenFx>; mods?: StatMod[] }

export const OMENS: readonly Omen[] = [
  { id: 'thinlight', name: 'Thin Light', text: 'The torches burn low and the dark is thick.', B: 12, fx: { light: 0.45, fog: 1.9 } },
  { id: 'crowded', name: 'Crowded Graves', text: 'Packs are 35% larger.', B: 22, fx: { pack: 1.35 } },
  { id: 'vigil', name: 'Iron Vigil', text: 'Foes have 35% more life.', B: 20, fx: { hp: 1.35 } },
  { id: 'redtide', name: 'Red Tide', text: 'Foes hit 25% harder.', B: 25, fx: { power: 1.25 } },
  { id: 'throes', name: 'Death Throes', text: 'Every foe bursts when it falls.', B: 16, fx: { volatile: true } },
  { id: 'wake', name: 'Champions’ Wake', text: 'A champion leads every pack.', B: 35, fx: { champions: true } },
  { id: 'spite', name: 'Builders’ Spite', text: 'Traps strike far more often.', B: 10, fx: { trapPeriod: 2.3 / 3.5 } },
  { id: 'gourds', name: 'Dry Gourds', text: 'Healing is 50% weaker.', B: 18, fx: {}, mods: [{ stat: 'healInc', value: -50 }] },
]
export const omenById = (id: string) => OMENS.find((o) => o.id === id)

export type School = 'Tide' | 'Sun' | 'Storm' | 'Root' | 'Pact'
/** perAl: added to each mod's value per foe level. A boon with a proc is held once, a stat boon up to three times */
export type Boon = { id: string; school: School; name: string; text: string; mods?: StatMod[]; perAl?: number; proc?: Proc }

const m = (stat: StatMod['stat'], value: number): StatMod => ({ stat, value })
export const BOONS: readonly Boon[] = [
  { id: 'riptide', school: 'Tide', name: 'Riptide Step', text: '+10% move speed, +20% dodge window.', mods: [m('moveSpeed', 10), m('dodgeWindow', 20)] },
  { id: 'secondwave', school: 'Tide', name: 'Second Wave', text: '+25% skill damage, 10% faster cooldowns.', mods: [m('skillDmg', 25), m('cooldownRed', 10)] },
  { id: 'coldwater', school: 'Tide', name: 'Cold Water', text: 'Dodging stuns nearby foes for 1.2 s (every 4 s).', proc: { on: 'dodge', effect: 'stun', value: 1.2, cooldown: 4 } },
  { id: 'deepwell', school: 'Tide', name: 'Deep Well', text: '+40% spirit regeneration, +6 spirit on kill.', mods: [m('spiritRegen', 40), m('spiritOnKill', 6)] },
  { id: 'provides', school: 'Tide', name: 'The Sea Provides', text: 'A kill heals 3% of your life.', proc: { on: 'kill', effect: 'heal', value: 3 } },
  { id: 'noon', school: 'Sun', name: 'Noon Without End', text: '+25% area, +10% skill damage.', mods: [m('areaInc', 25), m('skillDmg', 10)] },
  { id: 'lastlight', school: 'Sun', name: 'Last Light', text: 'Falling below 35% life: +40% damage for 4 s.', proc: { on: 'lowLife', effect: 'fury', value: 40 } },
  { id: 'sunedge', school: 'Sun', name: 'Sun Edge', text: '+18% damage.', mods: [m('dmgInc', 18)] },
  { id: 'echo', school: 'Sun', name: 'Ancestor Echo', text: 'A heavy blow leaps to another foe for 50%.', proc: { on: 'heavy', effect: 'chain', value: 50 } },
  { id: 'thunder', school: 'Storm', name: 'Answering Thunder', text: 'When hurt, lightning strikes a second foe for 80% weapon power (every 2 s).', proc: { on: 'hurt', effect: 'chain', value: 80, cooldown: 2 } },
  { id: 'weather', school: 'Storm', name: 'Unbroken Weather', text: 'The storm gathers 50% faster.', mods: [m('stormGain', 50)] },
  { id: 'eye', school: 'Storm', name: 'Eye of Calm', text: '+10% critical chance, +30% critical damage.', mods: [m('critChance', 10), m('critDamage', 30)] },
  { id: 'drumbeat', school: 'Storm', name: 'Drumbeat', text: 'A kill quickens you by 8% for 4 s.', proc: { on: 'kill', effect: 'haste', value: 8 } },
  { id: 'mangrove', school: 'Root', name: 'Mangrove Stance', text: 'Take 12% less damage.', mods: [m('dmgRed', 12)] },
  { id: 'urchin', school: 'Root', name: 'Urchin Skin', text: 'Foes that strike you up close take 8 damage, +2 per foe level.', mods: [m('thorns', 8)], perAl: 2 },
  { id: 'saltward', school: 'Root', name: 'Salt Ward', text: 'Felling a champion or greater raises a tide shield for 4 s.', proc: { on: 'eliteKill', effect: 'shield', value: 4 } },
  { id: 'glasstide', school: 'Pact', name: 'Glass Tide', text: '+50% damage. You take 33% more.', mods: [m('dmgInc', 50), m('dmgRed', -33)] },
  { id: 'greed', school: 'Pact', name: 'Drowned Greed', text: '+40% gold, +20% magic find. Healing is 30% weaker.', mods: [m('goldFind', 40), m('magicFind', 20), m('healInc', -30)] },
]
export const boonById = (id: string) => BOONS.find((b) => b.id === id)

export const newDelve = (): DelveSave => ({ best: Array<number>(8).fill(0), lore: [], runs: 0 })
export const maxDepth = (j: Journey, site: number) => Math.min(MAX_DEPTH, (j.delve?.best[site] ?? 0) + 1)
/** Foe and drop level of a floor. Pass it to combat.start and life.spill: underground landLevel reads island 0 */
// site: the temple asked about. A roaming level hangs on the island, and outdoors j says home, not the door you stand at
export const delveAl = (j: Journey, depth: number, site = j.cave >= 0 ? j.cave : (j.delve?.run?.site ?? -1)) => Math.min(MAX_AL, storyLevel({ ...j, cave: site }) + 2 * (depth - 1))

export const omenBonus = (run: { omens: readonly string[] }) => run.omens.reduce((n, id) => n + (omenById(id)?.B ?? 0), 0)
export const omenFx = (run: { omens: readonly string[] }): OmenFx =>
  Object.assign({ light: 1, fog: 1, pack: 1, hp: 1, power: 1, trapPeriod: 1, volatile: false, champions: false }, ...run.omens.map((id) => omenById(id)?.fx))

/** For combat.gear() to append to its buffs. Stacked boons repeat their mods; omens add their price (xp, gold, dry gourds) */
export function delveMods(run: Run, al: number): StatMod[] {
  const B = omenBonus(run)
  return [
    ...run.boons.flatMap((id) => {
      const b = boonById(id)
      return (b?.mods ?? []).map((x) => m(x.stat, x.value + (b!.perAl ?? 0) * al))
    }),
    ...run.omens.flatMap((id) => omenById(id)?.mods ?? []),
    ...(B ? [m('xpGain', B / 2), m('goldFind', B)] : []),
  ]
}
/** For combat.event() to append to aggregate.procs */
export const delveProcs = (run: Run): ProcSource[] =>
  run.boons.flatMap((id) => {
    const b = boonById(id)
    return b?.proc ? [{ key: `boon_${b.id}`, name: b.name, proc: b.proc }] : []
  })

const holds = (boons: readonly string[], b: Boon) => boons.filter((id) => id === b.id).length
const stackCap = (b: Boon) => (b.proc ? 1 : 3)
/** Up to 3 different boons that can still be taken, at most one of them a pact; [] when the hands are full */
export function offer(run: Run, rng: () => number): string[] {
  let pool = run.boons.length < MAX_BOONS ? BOONS.filter((b) => holds(run.boons, b) < stackCap(b)) : []
  const out: string[] = []
  while (out.length < 3 && pool.length) {
    const pick = pool[Math.floor(rng() * pool.length)]
    out.push(pick.id)
    pool = pool.filter((b) => b !== pick && !(pick.school === 'Pact' && b.school === 'Pact'))
  }
  return out
}

/** A fresh floor; `from` is the run being taken deeper and keeps its boons, hoard and tallies.
 *  Pure: the Director stores it (j.delve ??= newDelve(); j.delve.run = it) and then counts j.delve.runs++ */
export function newRun(j: Journey, site: number, depth: number, omens: readonly string[], from?: Run): Run {
  const d = Math.max(1, Math.min(maxDepth(j, site), Math.floor(depth) || 1))
  const seed = hash32(`delve:${site}:${d}:${j.delve?.runs ?? 0}`) || 1 // 0 is the story floor
  // the depth binds omens of its own, which pay like chosen ones; drawn from the seed alone, so they hold still while the player toggles
  const rng = mulberry32(seed),
    bound: string[] = []
  for (let n = d >= 7 ? 2 : d >= 4 ? 1 : 0; n > 0; n--) {
    const rest = OMENS.filter((o) => !bound.includes(o.id))
    bound.push(rest[Math.floor(rng() * rest.length)].id)
  }
  const picked = [...new Set(omens)].filter((id) => omenById(id) && !bound.includes(id)).slice(0, MAX_CHOSEN_OMENS)
  picked.push(...bound)
  return {
    site, depth: d, seed, omens: picked,
    boons: [...(from?.boons ?? [])], offer: from?.offer, done: [], seals: 0,
    gold: from?.gold ?? 0, shares: from?.shares ?? 0, slain: from?.slain ?? 0, secs: from?.secs ?? 0, paid: from?.paid,
  }
}

// The hoard: paid on surfacing, halved by death. Items already on the ground are never taken back.
export function hoardWarden(run: Run, al: number) {
  run.gold += 30 + 3 * al * run.depth
  run.shares += 1 + omenBonus(run) / 50
}
export function hoardReliquary(run: Run) {
  if (run.depth >= 2) run.shares += 1
}
export function hoardFall(run: Run) {
  run.gold = Math.floor(run.gold / 2)
  run.shares /= 2
}
/** War Caches the hoard pays on surfacing: one for a whole share (any warden kill), then one per two, 3 at most */
export const hoardCaches = (run: Run) => (run.shares < 1 ? 0 : Math.min(3, Math.max(1, Math.floor(run.shares / 2))))
export const chestGold = (run: Run, al: number) => Math.round((60 + 4 * al) * (1 + omenBonus(run) / 100))
/** Added to the sampled magic find of drops and chests, past the gear cap on purpose */
export const mfBonus = (run: Run) => omenBonus(run) + 10 * (run.depth - 1)

const int = (n: unknown, lo: number, hi: number) => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi
const amount = (n: unknown) => Number.isFinite(n) && (n as number) >= 0 && (n as number) < 1e9
const list = <T>(v: unknown, max: number, ok: (e: T) => unknown): v is T[] => Array.isArray(v) && v.length <= max && v.every(ok)
const distinct = (v: readonly unknown[]) => new Set(v).size === v.length

function validRun(v: Run) {
  return (
    !!v && typeof v === 'object' &&
    int(v.site, 0, 7) && int(v.depth, 1, MAX_DEPTH) && int(v.seed, 0, 0xffffffff) && int(v.seals, 0, 2) &&
    list<string>(v.omens, 5, omenById) && distinct(v.omens) &&
    list<string>(v.boons, MAX_BOONS, boonById) && v.boons.every((id) => holds(v.boons, boonById(id)!) <= stackCap(boonById(id)!)) &&
    (v.offer === undefined || (list<string>(v.offer, 3, boonById) && distinct(v.offer))) &&
    list<string>(v.done, 40, (k) => typeof k === 'string' && /^[a-z]{1,6}\d{0,3}$/.test(k)) &&
    [v.gold, v.shares, v.slain, v.secs, v.paid ?? 0].every(amount)
  )
}
/** lore: tablets read, as site * 3 + index */
export function validDelve(x: unknown): x is DelveSave | undefined {
  if (x === undefined) return true
  if (!x || typeof x !== 'object') return false
  const d = x as DelveSave
  return (
    list<number>(d.best, 8, (n) => int(n, 0, MAX_DEPTH)) && d.best.length === 8 && Object.keys(d.best).length === 8 && // every() skips holes
    list<number>(d.lore, 24, (n) => int(n, 0, 23)) && distinct(d.lore) &&
    int(d.runs, 0, 1e9) &&
    (d.run === undefined || validRun(d.run))
  )
}
