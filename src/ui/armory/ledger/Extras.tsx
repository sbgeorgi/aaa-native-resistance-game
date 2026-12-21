'use client'
// The 0.24 layers of the stat ledger and the Stats & Materials sheet: awakenings, the More multiplier and worn tenets.
import {
  AFFIX_FAMILY_BY_ID, AWAKENINGS, COND_LABEL, MORE_CAP, familyText, modText, moreBreakdown, moreMult,
  type Aggregate, type AttrKey, type CondId,
} from '@/game/items'
import { slotName } from '../ItemTooltipCard'
import './extras.css'

const NO_FLAGS: ReadonlySet<CondId> = new Set()

export function Awakenings({ attr, total, main }: { attr: AttrKey; total: number; main: boolean }) {
  return (
    <ul className="sx-awk" aria-label="Awakenings">
      {AWAKENINGS[attr].map((a) => {
        const lit = total >= a.at
        const mods = a.mods.filter((m) => main || !m.main)
        return (
          <li key={a.at} className={lit && mods.length ? 'lit' : 'dim'}>
            <b>{a.at}</b> {a.name}: {mods.length ? mods.map(modText).join(', ') : 'needs this as your weapon attribute'}
            <span className="sx-sr">{lit ? ' (active)' : ' (locked)'}</span>
          </li>
        )
      })}
    </ul>
  )
}

// More entries do not add: the highest of each class multiplies, up to the cap.
export function MoreAndTenets({ agg }: { agg: Aggregate }) {
  const live = moreBreakdown(agg.more, NO_FLAGS)
  const later = agg.more.filter((e) => e.when || e.skill)
  return (
    <>
      <div className="sx-block">
        <h4>
          More damage <small>×{moreMult(agg.more, NO_FLAGS).toFixed(2)} of ×{MORE_CAP.toFixed(2)}</small>
        </h4>
        {!agg.more.length && <p className="sx-dim">No source yet: awakenings, uniques, aspects and Currents grant it.</p>}
        <ul>
          {live.map((e, i) => (
            <li key={i} className={e.beaten ? 'sx-dim' : ''}>
              <span>{e.source}{e.beaten ? ' (beaten in its class)' : ''}</span>
              <b>{e.value > 0 ? '+' : ''}{e.value}%</b>
            </li>
          ))}
          {later.map((e, i) => (
            <li key={'l' + i} className="sx-dim">
              <span>{e.source} ({e.when ? COND_LABEL[e.when] : `${e.skill} only`})</span>
              <b>{e.value > 0 ? '+' : ''}{e.value}%</b>
            </li>
          ))}
        </ul>
      </div>
      {agg.tenets.length > 0 && (
        <div className="sx-block">
          <h4>Tenets</h4>
          <ul>
            {agg.tenets.map((t, i) => {
              const fam = AFFIX_FAMILY_BY_ID[t.family as keyof typeof AFFIX_FAMILY_BY_ID]
              return (
                <li key={i} className={t.active ? '' : 'sx-dim'}>
                  <span>
                    {fam ? familyText(fam, t.value) : t.family}
                    {t.active ? '' : ' (inactive: a higher roll is worn)'}
                  </span>
                  <b>{slotName(t.slot)}</b>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </>
  )
}
