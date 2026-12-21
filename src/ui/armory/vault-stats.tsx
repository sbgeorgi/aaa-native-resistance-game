'use client'
// The stat tabs under the paper doll (Mockup A character surface): Offence / Defence / General rows of what the gear gives, and the attribute rows
// with what one point buys. The headline numbers are NOT repeated here (one number once): attack, armor and life sit above the doll.
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { ATTR_KEYS, ATTR_LABEL, ATTR_RULES, FLAT_STATS, STAT_HELP, STAT_LABEL, aggregateStats, type StatKey } from '@/game/items'
import type { Journey } from '@/game/journey'
import { cap } from './ItemTooltipCard'

type Tab = 'off' | 'def' | 'gen' | 'attr'
const OFFENCE: readonly StatKey[] = ['dmgInc', 'critChance', 'critDamage', 'attackSpeed', 'skillDmg', 'poiseDmg', 'riposteDmg', 'cooldownRed']
const DEFENCE: readonly StatKey[] = ['armorInc', 'dmgRed', 'blockMit', 'parryWindow', 'lifeInc', 'healInc', 'thorns', 'shieldDur']
const TABS: readonly [Tab, string][] = [['off', 'Offence'], ['def', 'Defence'], ['gen', 'General'], ['attr', 'Attributes']]
const ALWAYS: readonly StatKey[] = ['dmgInc', 'lifeInc']
const round2 = (x: number) => Math.round(x * 100) / 100
const fmt = (k: StatKey, v: number) => `${round2(v)}${FLAT_STATS.has(k) ? '' : '%'}`
const perPoint = (k: (typeof ATTR_KEYS)[number]) => ATTR_RULES[k].map((r) => `+${r.per}${FLAT_STATS.has(r.stat) ? '' : '%'} ${STAT_LABEL[r.stat]}`).join(', ')

export function StatTabs({ j, main, points, onAdd }: { j: Journey; main: (typeof ATTR_KEYS)[number]; points: number; onAdd: (k: (typeof ATTR_KEYS)[number]) => void }) {
  const [tab, setTab] = useState<Tab>(points > 0 ? 'attr' : 'off')
  const agg = aggregateStats(j)
  const shown = new Set<StatKey>([...OFFENCE, ...DEFENCE, 'armor']) // armor is the headline above the doll
  const keys: readonly StatKey[] =
    tab === 'off'
      ? OFFENCE
      : tab === 'def'
        ? DEFENCE
        : (Object.keys(agg.stats) as StatKey[]).filter((k) => !shown.has(k) && !(ATTR_KEYS as readonly string[]).includes(k))
  const rows = keys.filter((k) => agg.raw[k] !== 0 || ALWAYS.includes(k))
  return (
    <section className="chr-stats" aria-label="Character stats">
      <div className="chr-stabs" role="group" aria-label="Stat sheet">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
            {id === 'attr' && points > 0 && <em>{points}</em>}
          </button>
        ))}
      </div>
      {tab === 'attr' ? (
        <ul className="chr-srows chr-attrs-a">
          {ATTR_KEYS.map((k) => (
            <li key={k} className={main === k ? 'main' : ''} title={STAT_HELP[k]}>
              <span className="chr-sname">
                {ATTR_LABEL[k]}
                {main === k && <small>Main</small>}
              </span>
              <b className="a-num">{Math.round(agg.attrs[k])}</b>
              <span className="chr-sper">{perPoint(k)} a point</span>
              {points > 0 && (
                <button type="button" className="chr-plus" aria-label={`Add a point to ${ATTR_LABEL[k]}`} onClick={() => onAdd(k)}>
                  <Plus />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="chr-srows">
          {rows.length ? (
            rows.map((k) => (
              <li key={k} title={STAT_HELP[k]}>
                <span className="chr-sname">{cap(STAT_LABEL[k])}</span>
                <b className="a-num">{fmt(k, agg.stats[k])}</b>
              </li>
            ))
          ) : (
            <li className="chr-snone">Nothing here yet: gear and attributes fill this list.</li>
          )}
        </ul>
      )}
    </section>
  )
}
