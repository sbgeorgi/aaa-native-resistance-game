'use client'
// Craft history log (mockup B forge, right column). Every successful bench action adds one row with what it did and what it cost;
// the running total sits in the head. `odds` is the typed slot for Wire: the disclosed odds of an action (orbs, altar, imbue) print under its row.
import { useState, useSyncExternalStore } from 'react'

export type HistoryEntry = {
  id: number
  text: string // result line, e.g. "Socket added"
  item: string // the item worked on
  cost: [string, number][] // what the action spent, [material id | 'gold', amount]
  odds?: string // one line of disclosed odds (12 px muted); Wire fills it for the random operations
}

const NARROW = '(max-width: 560px)'
const watchNarrow = (cb: () => void) => {
  const m = matchMedia(NARROW)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}
const total = (entries: HistoryEntry[]): [string, number][] => {
  const sum = new Map<string, number>()
  for (const e of entries) for (const [id, n] of e.cost) sum.set(id, (sum.get(id) ?? 0) + n)
  return [...sum]
}

// fmt turns a cost list into the bench's own words ("40 Guanín · 1 Whetstone"), so material names stay in ForgeBench.
export function ForgeHistory({ entries, fmt }: { entries: HistoryEntry[]; fmt: (c: [string, number][]) => string }) {
  const narrow = useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches, () => false)
  const [open, setOpen] = useState(false)
  const spent = fmt(total(entries))
  const shown = !narrow || open
  const title = (
    <>
      <span>History</span>
      <small>{entries.length === 0 ? 'none yet' : `${entries.length} ${entries.length === 1 ? 'action' : 'actions'}`}</small>
    </>
  )
  return (
    <section className={'fg-hist' + (shown ? ' open' : '')} aria-label="Craft history">
      <h3 className="fg-hist-h">
        {narrow ? (
          <button type="button" className="fg-hist-t" aria-expanded={open} aria-controls="fg-hist-body" onClick={() => setOpen(!open)}>
            {title}
          </button>
        ) : (
          title
        )}
      </h3>
      {shown && (
        <div id="fg-hist-body" className="fg-hist-body">
          {spent && (
            <p className="fg-hist-sum">
              Spent <b>{spent}</b>
            </p>
          )}
          {entries.length === 0 ? (
            <p className="fg-hint">Nothing crafted yet. Each change you make is listed here, newest first, with what it cost.</p>
          ) : (
            <ol className="fg-hist-list" aria-live="polite" aria-relevant="additions">
              {entries.map((e, i) => (
                <li key={e.id} className={'fg-hist-row' + (i === 0 ? ' new b-sweep b-fade' : '')}>
                  <span className="fg-hist-t1">{e.text}</span>
                  <span className="fg-hist-cost">{fmt(e.cost)}</span>
                  <span className="fg-hist-item">{e.item}</span>
                  {e.odds && <span className="fg-hist-odds">{e.odds}</span>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  )
}
