// The living world's lines: loot feed, banner, kill streak, event and contracts. All read the sim, none write it
import { useState } from 'react'
import { itemName, rarityLabel, RARITY_COLORS } from '@/game/items'
import type { FeedArt } from '@/game/living'
import type { Simulation } from '@/game/simulation'
import { jobsOf } from '@/game/water/jobs'
import { islands } from '@/game/world'
import { hasStackArt, ItemIcon, StackIcon } from '@/ui/armory/ItemIcon'
import { plate } from '@/game/packs'
import { header } from '@/game/places'
import { Art } from './ActionBar'
import { bannerSub, bossOf, buffsOf, feedLines, phaseTicks } from './view'

/** A gear drop's own render, a stack's painting, else the sun of the coin purse */
function Picture({ art }: { art?: FeedArt }) {
  if (art && typeof art !== 'string') return <ItemIcon item={art} size={30} />
  if (art && hasStackArt(art)) return <StackIcon id={art} size={30} />
  // eslint-disable-next-line @next/next/no-img-element -- kit art
  return <img className="av-icon" src="/ui/kit/sun.webp" width={30} height={30} alt="" />
}

export function Feed({ sim }: { sim: Simulation }) {
  return (
    <ul className="loot-feed" role="log" aria-label="Recent loot">
      {feedLines(sim).map((l) => (
        <li key={l.id} style={{ color: l.color }}>
          <Picture art={l.art} />
          <span>
            {l.text}
            {l.n > 1 && ` ×${l.n}`}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function Banner({ sim, hide }: { sim: Simulation; hide?: (b: { title: string; sub: string }) => boolean }) {
  const b = sim.life.banner,
    line = b && bannerSub(b.sub, sim.below ? header(sim.j.cave) : '')
  return (
    <div className="herald-live" role="status" aria-live="polite">
      {b && line !== undefined && !hide?.(b) && (
        <div key={b.id} className={`herald ${b.tone}` + (sim.time - b.t > b.hold - 0.2 ? ' out' : '')}>
          <b>{b.title}</b>
          {line && <span>{line}</span>}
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

// Moves linked without a break: how many, the last few, and the time left to add another
export function Flow({ sim }: { sim: Simulation }) {
  const { n, until, names } = sim.flow,
    left = (until - sim.time) / 1.9
  if (left <= 0 || n < 2) return null
  return (
    <div className="flow-line" aria-hidden="true">
      <b>{n}×</b>
      <i>{names.slice(-3, -1).map((m) => m + ' · ')}</i>
      {names[names.length - 1]}
      <u style={{ width: `${Math.min(1, left) * 100}%` }} />
    </div>
  )
}

const IDLE = 8 // seconds without progress before the contracts fade back

export function Board({ sim }: { sim: Simulation }) {
  const event = sim.events.view ?? sim.wilds.view,
    contracts = sim.contracts.view,
    quests = sim.errands.view,
    sig = contracts.map((c) => c.id + ':' + c.n).join(),
    // two of this harbour's open sea jobs, the started ones first; one a tracked errand already names is not said twice,
    // and sea work takes three lines at most
    done = sim.water.save.jobs ?? {},
    jobs = (sim.location < 8 ? jobsOf(sim.location) : []).filter((v) => done[v.id] >= 0 && !quests.some((q) => q.job === v.id)).sort((a, b) => done[b.id] / b.goal - done[a.id] / a.goal).slice(0, Math.max(0, Math.min(2, 3 - quests.filter((q) => q.job).length)))
  const [wake, setWake] = useState({ sig, at: sim.time })
  if (wake.sig !== sig) setWake({ sig, at: sim.time })
  if (!event && !contracts.length && !quests.length && !jobs.length) return null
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
          <span>
            <b>{q.name}</b> · {q.step}
          </span>
          {/* never cut: the count and the way to go */}
          <em>
            {q.of > 1 && ` ${q.n}/${q.of}`} · {q.d > 900 ? islands[q.site].name : `${q.d} m`}
          </em>
        </p>
      ))}
      {jobs.map((v) => (
        <p key={v.id} className="board-quest">
          <b>{v.name}</b> · {done[v.id]}/{v.goal}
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

const DROP_HOLD = 3.5, // seconds
  DROP_WAIT = 1.5 // the death that dropped it plays first

/** A legendary, unique or set piece has fallen: said once, at the side */
export function DropBanner({ sim }: { sim: Simulation }) {
  const d = sim.life.drop
  const age = d ? sim.time - d.t : 0
  if (!d || age < DROP_WAIT || age > DROP_WAIT + DROP_HOLD) return null
  return (
    <div key={d.item.uid} className={`drop-banner ${d.item.rarity}`} style={{ color: RARITY_COLORS[d.item.rarity].hex }} role="status">
      <ItemIcon item={d.item} size={58} />
      <span>
        <small>{rarityLabel(d.item)} drop</small>
        <b>{itemName(d.item)}</b>
      </span>
    </div>
  )
}

export function Buffs({ sim }: { sim: Simulation }) {
  return (
    <ul className="buffs" aria-label="Timed effects">
      {buffsOf(sim).map((b) => (
        <li key={b.id} title={b.name} aria-label={`${b.name}, ${Math.ceil(b.left)} s`}>
          <Art skill={b.art} />
          <b>{Math.ceil(b.left)}</b>
        </li>
      ))}
    </ul>
  )
}

export function BossBar({ sim }: { sim: Simulation }) {
  const m = sim.inBattle ? bossOf(sim.combat.mobs, sim.j) : undefined
  if (!m) return null
  const { name, level, tags } = plate(sim, m),
    kind = [m.script ? sim.delve?.warden?.title : name !== m.name ? m.name : '', tags].filter(Boolean).join(' · '),
    sub = [level ? `Level ${level}` : '', kind || (m.boss ? `Phase ${m.phase}` : '')].filter(Boolean).join(' · '),
    share = Math.max(0, m.hp / m.max),
    poise = m.staggered > 0 ? 1 : Math.min(1, m.poise / 100)
  return (
    <div className="boss-bar" key={name}>
      <h2>{name}</h2>
      <p>{sub}</p>
      <div
        className="boss-life"
        role="progressbar"
        aria-label={`${name} life`}
        aria-valuemin={0}
        aria-valuemax={Math.round(m.max)}
        aria-valuenow={Math.round(m.hp)}
      >
        <u style={{ width: share * 100 + '%' }} />
        <i style={{ width: share * 100 + '%' }} />
        {phaseTicks(m).map((at) => (
          <s key={at} style={{ left: at * 100 + '%' }} />
        ))}
      </div>
      {!m.boat && (
        <div className={'boss-poise' + (m.staggered > 0 ? ' open' : '')} title="Stagger">
          <i style={{ width: poise * 100 + '%' }} />
          {m.staggered > 0 && <b>Staggered</b>}
        </div>
      )}
    </div>
  )
}
