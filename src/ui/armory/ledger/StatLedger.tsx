'use client'
// The stat ledger (mockup B "Navigator's Ledger"): headline numbers, attributes with per-point effect text, one tab per stat group,
// and the set block. Always populated; a row that changed since the last render flashes its delta for 1.2 s. The same component
// is the compact ledger under the equipment list (inventory view) and the full ledger (character view).
import { useEffect, useState, type MouseEvent } from 'react'
import { Minus, Plus, Sparkles } from 'lucide-react'
import { weapons } from '@/game/catalog'
import {
  ATTR_KEYS, ATTR_LABEL, ATTR_RULES, CAPS, MAIN_ATTR_DMG, SCHOOL_ATTR, STAT_HELP, aggregateStats, armorReduction,
  headline, modText, procText, statText, weaponPower, type StatKey,
} from '@/game/items'
import { maxHp, type Journey } from '@/game/journey'
import { SpiralGlyph } from '../../Ornaments'
import { Awakenings, MoreAndTenets } from './Extras'
import { GROUPS, ALWAYS, fmt, groupKeys, label, round2, usePending, wornSets } from './ledgerData'

type Props = {
  j: Journey
  compact?: boolean
  done: (msg?: string) => void
  note: (message: string) => void
  onSheet: (e: MouseEvent<HTMLElement>) => void
}

export function StatLedger({ j, compact, done, note, onSheet }: Props) {
  const agg = aggregateStats(j),
    stats = agg.stats,
    w = weapons[j.weapon],
    head = headline(stats, weaponPower(j.equipped.weapon, j.weapon), maxHp(j)),
    points = usePending(j),
    main = SCHOOL_ATTR[j.weapon],
    [tab, setTab] = useState(0),
    shown: StatKey[] = [...GROUPS.flatMap((g) => groupKeys(g)), ...ATTR_KEYS],
    snap: Record<string, number> = Object.fromEntries(shown.map((k) => [k, round2(stats[k] ?? 0)])),
    sig = shown.map((k) => snap[k]).join() + '|' + head.attack + '|' + head.armor + '|' + head.life,
    [seen, setSeen] = useState({ sig, snap }),
    [flash, setFlash] = useState<Record<string, 'up' | 'down'>>({})
  // A changed value is compared with the last render's (state, not a ref, so it stays pure): rows that moved flash green or red.
  if (seen.sig !== sig) {
    const next: Record<string, 'up' | 'down'> = {}
    for (const k of Object.keys(snap)) if (snap[k] !== seen.snap[k]) next[k] = snap[k] > seen.snap[k] ? 'up' : 'down'
    setSeen({ sig, snap })
    setFlash(next)
  }
  useEffect(() => {
    if (!Object.keys(flash).length) return
    const t = setTimeout(() => setFlash({}), 1300)
    return () => clearTimeout(t)
  }, [flash])

  const group = GROUPS[tab],
    keys = groupKeys(group).filter((k) => agg.raw[k] !== 0 || ALWAYS.includes(k)),
    sets = wornSets(j.equipped),
    reduction = armorReduction(stats.armor, j.level)

  const row = (k: StatKey) => {
    const capped = CAPS[k] !== undefined && agg.raw[k] > (CAPS[k] as number) - 1e-9,
      f = flash[k]
    return (
      <li key={k + ':' + snap[k]} className={f ? (f === 'up' ? 'b-flash-up' : 'b-flash-down') : undefined} title={STAT_HELP[k]}>
        <span>{label(k)}</span>
        <b className={'b-num' + (f ? (f === 'up' ? ' b-up' : ' b-down') : '')}>
          {fmt(k, stats[k])}
          {capped && <em> cap{agg.raw[k] > (CAPS[k] as number) ? ` (${fmt(k, agg.raw[k])} raw)` : ''}</em>}
        </b>
        {k === 'armor' && !compact && <small>Blocks {round2(reduction * 100)}% of a land hit at level {j.level}.</small>}
      </li>
    )
  }

  return (
    <section className={'lg' + (compact ? ' compact' : '')} aria-label="Stat ledger">
      <div className="lg-head" role="group" aria-label="Headline stats">
        {(
          [
            ['Offence', head.attack],
            ['Armor', head.armor],
            ['Life', head.life],
          ] as const
        ).map(([name, v]) => (
          <div key={name} className={flash[name === 'Offence' ? 'dmgInc' : name === 'Armor' ? 'armor' : 'lifeInc'] ? 'lg-changed' : undefined}>
            <strong key={v} className="b-hero-num b-tick">
              {v.toLocaleString('en-US')}
            </strong>
            <span className="b-eyebrow">{name}</span>
          </div>
        ))}
      </div>
      <i className="b-rule" aria-hidden="true" />

      <div className="lg-attrs">
        {ATTR_KEYS.map((k) => {
          const f = flash[k]
          return (
            <div key={k + ':' + snap[k]} className={'lg-attr' + (main === k ? ' main' : '') + (f ? (f === 'up' ? ' b-flash-up' : ' b-flash-down') : '')} title={STAT_HELP[k]}>
              <span className="lg-attr-name">
                {ATTR_LABEL[k]}
                {main === k && <small>main</small>}
              </span>
              <b className="b-num">
                {Math.round(agg.attrs[k])}
                {points.pend[k] ? <em> +{points.pend[k]}</em> : null}
              </b>
              {points.free > 0 && (
                <span className="sx-step">
                  <button type="button" className="chr-plus" disabled={points.left < 1} aria-label={`Add a point to ${ATTR_LABEL[k]}`} onClick={() => points.add(k, 1)}>
                    <Plus aria-hidden />
                  </button>
                  {points.pend[k] ? (
                    <button type="button" className="chr-plus" aria-label={`Take back a point from ${ATTR_LABEL[k]}`} onClick={() => points.add(k, -1)}>
                      <Minus aria-hidden />
                    </button>
                  ) : null}
                </span>
              )}
              {!compact && (
                <small className="lg-per">
                  Each point: {ATTR_RULES[k].map((r) => statText(r.stat, r.per)).join(', ')}
                  {main === k ? `, ${statText('dmgInc', MAIN_ATTR_DMG)}` : ''}
                </small>
              )}
              {!compact && <Awakenings attr={k} total={agg.attrs[k]} main={main === k} />}
            </div>
          )
        })}
        {points.free > 0 && (
          <span className="chr-points">
            {points.left} point{points.left === 1 ? '' : 's'} to spend
          </span>
        )}
        {points.total > 0 && (
          <div className="sx-pend">
            <button
              type="button"
              className="chr-btn b-btn pri"
              onClick={() => {
                const r = points.confirm()
                if (!r.ok) return note(r.reason)
                done()
              }}
            >
              Confirm {points.total} point{points.total > 1 ? 's' : ''}
            </button>
          </div>
        )}
      </div>

      <div className="lg-tabs" role="group" aria-label="Stat groups">
        {GROUPS.map((g, i) => (
          <button key={g.name} type="button" className={'b-tab' + (i === tab ? ' on' : '')} aria-pressed={i === tab} aria-label={g.name} onClick={() => setTab(i)}>
            <SpiralGlyph name={g.glyph} />
            <span>{g.name}</span>
          </button>
        ))}
      </div>
      <ul className="lg-rows" aria-label={group.name}>
        {keys.map(row)}
      </ul>

      {!compact && <MoreAndTenets agg={agg} />}

      {!compact && (
        <div className="lg-sets">
          <h4 className="b-eyebrow">Set synergy</h4>
          {sets.length === 0 && <p className="b-soft">No set worn.</p>}
          {sets.map(({ set, n }) => (
            <div key={set.id} className="lg-set">
              <b className="b-name">{set.name}</b>
              <span className="b-pips" aria-label={`${n} of ${set.allowedBases.length} pieces`}>
                {set.allowedBases.map((_, i) => (
                  <i key={i} className={i < n ? 'on' : ''} />
                ))}
              </span>
              {([[2, set.twoPiece], [3, set.threePiece], [5, set.fivePiece ?? []]] as const)
                .filter(([, mods]) => mods.length)
                .map(([p, mods]) => (
                  <div key={p} className={n >= p ? 'lit' : 'dim'}>
                    ({p}) {mods.map(modText).join(', ')}
                  </div>
                ))}
              {set.capstone?.length ? <div className={n >= set.allowedBases.length ? 'lit' : 'dim'}>(Full set) {set.capstone.map(procText).join(' ')}</div> : null}
            </div>
          ))}
        </div>
      )}
      <button type="button" className="chr-btn chr-sheet b-btn" onClick={onSheet}>
        <Sparkles aria-hidden />
        Stats &amp; Materials
      </button>
    </section>
  )
}
