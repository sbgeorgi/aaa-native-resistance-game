// The living world's lines: loot feed, banner, kill streak, event and contracts. All read the sim, none write it
import { useState } from 'react'
import type { Simulation } from '@/game/simulation'
import { islands } from '@/game/world'
import { feedLines } from './view'

export function Feed({ sim }: { sim: Simulation }) {
  return (
    <ul className="loot-feed" role="log" aria-label="Recent loot">
      {feedLines(sim).map((l) => (
        <li key={l.id} style={{ color: l.color }}>
          {l.text}
          {l.n > 1 && ` ×${l.n}`}
        </li>
      ))}
    </ul>
  )
}

export function Banner({ sim }: { sim: Simulation }) {
  const b = sim.life.banner
  return (
    <div className="herald-live" role="status" aria-live="polite">
      {b && (
        <div key={b.id} className={`herald ${b.tone}` + (sim.time - b.t > b.hold - 0.2 ? ' out' : '')}>
          <b>{b.title}</b>
          {b.sub && <span>{b.sub}</span>}
        </div>
      )}
    </div>
  )
}

export function Streak({ sim }: { sim: Simulation }) {
  const { n, left, window } = sim.contracts.streak
  if (n < 3) return null
  return (
    <div className="kill-streak" aria-label={`Kill streak ${n}`}>
      <b>×{n}</b>
      <i>
        <u style={{ width: `${Math.max(0, Math.min(1, left / window)) * 100}%` }} />
      </i>
    </div>
  )
}

const IDLE = 8 // seconds without progress before the contracts fade back

export function Board({ sim }: { sim: Simulation }) {
  const event = sim.events.view,
    contracts = sim.contracts.view,
    quests = sim.errands.view,
    sig = contracts.map((c) => c.id + ':' + c.n).join()
  const [wake, setWake] = useState({ sig, at: sim.time })
  if (wake.sig !== sig) setWake({ sig, at: sim.time })
  if (!event && !contracts.length && !quests.length) return null
  return (
    <div className="board">
      {event && (
        <p className="board-event">
          <b>{event.name}</b> · {event.goal}
          {event.of > 1 && ` ${event.n}/${event.of}`}
          {event.left !== undefined && ` · ${Math.ceil(event.left)} s`}
        </p>
      )}
      {quests.map((q) => (
        <p key={q.id} className="board-quest">
          <b>{q.name}</b> · {q.step}
          {q.of > 1 && ` ${q.n}/${q.of}`} · {q.d > 900 ? islands[q.site].name : `${q.d} m`}
        </p>
      ))}
      <ul className={'contracts' + (sim.time - wake.at > IDLE ? ' idle' : '')} aria-label="Contracts">
        {contracts.map((c) => (
          <li key={c.id}>
            <span>{c.title}</span>
            <b>
              {c.n}/{c.of}
            </b>
          </li>
        ))}
        {/* the same prize on every line, and only the next one finished takes it */}
        {contracts[0] && (
          <li>
            <em>Next: {contracts[0].reward}</em>
          </li>
        )}
      </ul>
    </div>
  )
}
