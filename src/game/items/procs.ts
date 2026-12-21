// Proc engine (0.19 Armory). Pure: combat reports an event, this returns the effects to apply now.
// Sources: Aggregate.procs (uniques, aspects, full sets) and Aggregate.words (glyph words: a rite earns Offering, its
// invocation spends it). Combat owns one ProcState per fight session and applies each Fired effect itself.
import type { Aggregate } from './stats'
import type { EffectId, EventId, StatKey, StatMod } from './types'

export const BUFF_SECONDS = 4
export const OFFERING_CAP_MULT = 3 // a word banks at most 3 casts of Offering
type Buff = 'haste' | 'fury' | 'focus' | 'ward'
// What each timed buff adds while it runs (resolveStats takes them as its buffs argument).
export const BUFF_STATS: Readonly<Record<Buff, readonly StatKey[]>> = {
  haste: ['moveSpeed', 'attackSpeed'], fury: ['dmgInc'], focus: ['critChance'], ward: ['dmgRed'],
}
export const isBuff = (e: EffectId): e is Buff => e in BUFF_STATS

export interface ProcState {
  ready: Record<string, number>     // source key -> time it may fire again
  offering: Record<string, number>  // glyph word key -> banked Offering
  buffs: { effect: Buff; value: number; until: number }[]
}
export const newProcState = (): ProcState => ({ ready: {}, offering: {}, buffs: [] })

export interface Fired { effect: EffectId; value: number; source: string } // source: display name for the combat brief

// Report one event. `now` is the simulation clock in seconds. Offering earned by the 'offering' effect of a proc is shared out
// to every active word. A word fires its invocation as soon as its Offering covers the cost and its cooldown is over.
export function fireEvent(agg: Aggregate, st: ProcState, ev: EventId, now: number, rng: () => number): Fired[] {
  const out: Fired[] = []
  const can = (key: string) => (st.ready[key] ?? 0) <= now
  for (const { key, name, proc } of agg.procs) {
    if (proc.on !== ev || !can(key)) continue
    if (proc.chance !== undefined && rng() >= proc.chance) continue
    if (proc.cooldown) st.ready[key] = now + proc.cooldown
    out.push({ effect: proc.effect, value: proc.value, source: name })
  }
  const gainMult = 1 + agg.stats.offeringGain / 100
  const bonus = out.filter((f) => f.effect === 'offering').reduce((n, f) => n + f.value, 0)
  for (const w of agg.words) {
    let bank = st.offering[w.key] ?? 0
    const rKey = w.key + ':r'
    if (w.rite.on === ev && can(rKey)) {
      bank += w.rite.gain * gainMult
      if (w.rite.cooldown) st.ready[rKey] = now + w.rite.cooldown
    }
    bank += bonus
    const cap = w.invocation.cost * OFFERING_CAP_MULT
    if (bank >= w.invocation.cost && can(w.key)) {
      bank -= w.invocation.cost
      st.ready[w.key] = now + w.invocation.cooldown
      out.push({ effect: w.invocation.effect, value: w.invocation.value, source: `${w.rite.name} ${w.invocation.name}` })
    }
    st.offering[w.key] = Math.min(cap, bank)
  }
  return out.filter((f) => f.effect !== 'offering')
}

// Start or refresh a timed buff. The same effect does not stack: the larger value stays and the timer restarts.
export function addBuff(st: ProcState, effect: Buff, value: number, now: number, seconds = BUFF_SECONDS): void {
  const cur = st.buffs.find((b) => b.effect === effect)
  if (cur) { cur.value = Math.max(cur.value, value); cur.until = now + seconds }
  else st.buffs.push({ effect, value, until: now + seconds })
}
// The stat modifiers of the buffs still running (expired ones are dropped).
export function activeBuffs(st: ProcState, now: number): StatMod[] {
  st.buffs = st.buffs.filter((b) => b.until > now)
  return st.buffs.flatMap((b) => BUFF_STATS[b.effect].map((stat) => ({ stat, value: b.value })))
}
