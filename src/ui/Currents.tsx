// The skills tab of the backpack panel: techniques (variations and support seats), the four Currents (the sunstone Tide Path is each
// Current's foundation, path-point nodes below it) and a detail pane. Sunstones buy at once, as before; path points stay pending until Confirm.
import { useState, type CSSProperties } from 'react'
import { Eye, Shell, Sun as SunIcon, Zap } from 'lucide-react'
import { keyLabel, tidePath } from '@/game/catalog'
import { has, type Journey } from '@/game/journey'
import { campaign } from '@/game/missions'
import { GEM_BY_ID, respecCost } from '@/game/items'
import {
  allocateNode, BOARD, chooseVariation, CURRENTS, FOUNDATIONS, freshSeat, nodeBlock, ownsNode, pathPointsLeft, pathPointsSpent, resolveSeat,
  respecCurrents, SEAT_SLOT_LEVEL, SEATED_SKILLS, seatGem, SKILL_GATE, VARIATION_COST, VARIATIONS, type BoardNode, type CurrentId, type SkillId, type SkillMod,
} from '@/game/skills'
import { dist, nearSite, village } from '@/game/world'
import { SpiralGlyph } from './Ornaments'
import { stackArt } from './armory/art'
import './currents-b.css'

type Seated = (typeof SEATED_SKILLS)[number]
type Op = { node: number } | { skill: SkillId; v: 0 | 1 | 2 }
type Tab = 'Techniques' | CurrentId
const TECH: Record<Seated, { name: string; icon: typeof Zap }> = {
  sunburst: { name: 'Sunburst', icon: SunIcon },
  call: { name: 'Conch Call', icon: Shell },
  storm: { name: 'Unbound Storm', icon: Zap },
  vision: { name: 'Spirit Vision', icon: Eye },
}
const COLOR: Record<CurrentId, string> = { Wave: '#80c8ab', Sun: '#dfb879', Storm: '#a99be8', Sea: '#8fbf6a' }
// The stones gates the 0.23 Tide Path used (Storm, Sea) and the chain that restarts at each group's first node
const CHAIN_START = [0, 5, 10, 14]

const num = (v: number) => String(Math.round(v * 100) / 100)
const effect = (m: SkillMod) =>
  [
    m.power !== undefined && `damage x${num(m.power)}`,
    m.dmgMore && `${m.dmgMore > 0 ? '+' : ''}${num(m.dmgMore)}% more damage`,
    m.radius !== undefined && `area x${num(m.radius)}`,
    m.cdMult !== undefined && `cooldown x${num(m.cdMult)}`,
    m.crit && `+${num(m.crit)}% critical`,
    m.echo && `echo ${num(100 * m.echo)}%`,
    m.heal && `heal ${num(100 * m.heal)}%`,
    m.shield && `ward ${num(m.shield)} s`,
  ]
    .filter(Boolean)
    .join(' · ')

// A sunstone node is bought at once, as on the 0.23 Tide Path (gearVersion so the stats memo reads it)
function buyStone(j: Journey, n: BoardNode) {
  j.stones -= n.cost
  j.tidePath.push(n.id)
  j.gearVersion++
}
function apply(target: Journey, op: Op) {
  return 'node' in op ? allocateNode(target, op.node) : chooseVariation(target, op.skill, op.v)
}

export function Currents({ j, done }: { j: Journey; done: (msg?: string) => void }) {
  const [queued, setQueued] = useState<Op[]>([]),
    [sel, setSel] = useState<{ node: number } | { skill: Seated } | null>({ skill: 'sunburst' }),
    [tab, setTab] = useState<Tab>('Techniques'),
    [asking, setAsking] = useState(false),
    [why, setWhy] = useState('')

  // The pending points are replayed on a copy: an op that no longer fits (its prerequisite was taken back) drops out by itself
  const view = structuredClone({
    level: j.level, flags: j.flags, tidePath: j.tidePath, currents: j.currents ?? [], seats: j.seats ?? {}, inventory: j.inventory,
  }) as unknown as Journey
  const ops = queued.filter((op) => apply(view, op).ok)
  const pendingNode = (id: number) => ops.some((op) => 'node' in op && op.node === id)
  const pendingCost = pathPointsLeft(j) - pathPointsLeft(view)
  const site = nearSite(j)
  const camp = j.cave < 0 && site.id < 8 && dist(j, village(site.id)) < 43
  const campWhy = 'Only at a village camp'

  const take = (op: Op) => {
    setWhy('')
    setQueued([...ops, op])
  }
  const takeBack = (match: (op: Op) => boolean) => setQueued(ops.filter((op) => !match(op)))
  const confirm = () => {
    for (const op of ops) {
      const r = apply(j, op)
      if (!r.ok) setWhy(r.reason)
    }
    setQueued([])
    done('Path points confirmed')
  }
  const reset = () => {
    setAsking(false)
    const r = respecCurrents(j)
    if (!r.ok) return setWhy(r.reason)
    setQueued([])
    done('The Currents are clear')
  }
  const price = respecCost(j.level)
  const resetWhy = !pathPointsSpent(j) ? 'No path points spent' : !camp ? campWhy : j.gold < price ? 'Not enough guanín' : ''

  // Why a node cannot be taken now ('' = it can). Sunstone nodes keep the 0.23 chain and story gates.
  const block = (n: BoardNode) => {
    if (n.pool === 'path') return nodeBlock(view, n.id)
    const k = CURRENTS.indexOf(n.current)
    return k === 2 && !has(j, 'spirit_ray')
      ? 'Find the Laughing Ray'
      : k === 3 && !has(j, 'ship_caravel')
        ? 'Claim the Free Tide'
        : n.id !== CHAIN_START[k] && !j.tidePath.includes(n.id - 1)
          ? `Needs ${BOARD[n.id - 1].name}`
          : j.stones < n.cost
            ? 'Not enough sunstones'
            : ''
  }
  const press = (n: BoardNode) => {
    setSel({ node: n.id })
    if (pendingNode(n.id)) return takeBack((op) => 'node' in op && op.node === n.id)
    if (ownsNode(j, n.id) || block(n)) return
    if (n.pool === 'path') return take({ node: n.id })
    buyStone(j, n)
    done(n.name + ' unlocked')
  }
  const cost = (n: BoardNode) => (n.pool === 'stones' ? `${n.cost} sunstone${n.cost > 1 ? 's' : ''}` : `${n.cost} point${n.cost > 1 ? 's' : ''}`)
  const state = (n: BoardNode) => (ownsNode(j, n.id) ? 'owned' : pendingNode(n.id) ? 'pending' : block(n) ? 'locked' : 'open')
  const stateText = (n: BoardNode) => {
    const s = state(n)
    return s === 'owned' ? 'Learned' : s === 'pending' ? 'Pending · press to take back' : s === 'locked' ? block(n) : cost(n)
  }
  const gateText = (skill: Seated) => {
    const gate = SKILL_GATE[skill] as string
    if (has(j, gate)) return ''
    const m = campaign.find((x) => x.flags.includes(gate))
    return m ? `Complete “${m.name}” to learn it` : 'Not learned yet'
  }
  const gems = Object.keys(j.inventory).filter((id) => id.startsWith('gem_') && j.inventory[id] > 0 && GEM_BY_ID[id])

  const row = (n: BoardNode) => (
    <button
      key={n.id}
      type="button"
      className={'b-row cur-node' + (sel && 'node' in sel && sel.node === n.id ? ' on' : '') + (n.keystone ? ' keystone' : '')}
      data-state={state(n)}
      aria-disabled={state(n) === 'locked' || state(n) === 'owned'}
      onClick={() => press(n)}
      onFocus={() => setSel({ node: n.id })}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setSel({ node: n.id })}
    >
      <SpiralGlyph name={n.current.toLowerCase() as Lowercase<CurrentId>} />
      <strong>{n.name}</strong>
      <em>{n.pool === 'stones' ? tidePath[n.id][1] : n.text}</em>
      {/* a chain reason ("Needs X") is the row above and the details pane: kept in the row's name, not drawn on a desktop */}
      <small data-chain={(state(n) === 'locked' && /^needs /i.test(block(n))) || undefined}>{stateText(n)}</small>
    </button>
  )

  const technique = (skill: Seated) => {
    const { name, icon: Icon } = TECH[skill],
      seat = view.seats?.[skill] ?? freshSeat(),
      locked = gateText(skill),
      supports = seat.sup.map((g) => (g ? GEM_BY_ID[g]?.name : null)).filter(Boolean)
    return (
      <button
        key={skill}
        type="button"
        className={'b-row cur-tech' + (sel && 'skill' in sel && sel.skill === skill ? ' on' : '')}
        aria-pressed={!!sel && 'skill' in sel && sel.skill === skill}
        data-state={locked ? 'locked' : 'owned'}
        onClick={() => setSel({ skill })}
      >
        <Icon aria-hidden />
        <strong>{name}</strong>
        <kbd className="b-key">{keyLabel(j.settings.binds[skill])}</kbd>
        {locked ? (
          <small className="cur-why">{locked}</small>
        ) : (
          <>
            <span className="cur-chip">{VARIATIONS.find((v) => v.skill === skill && v.index === seat.v)?.name}</span>
            <small>{supports.length ? supports.join(' + ') : 'No support gem'}</small>
            <em>{effect(resolveSeat(view, skill)) || 'Base numbers'}</em>
          </>
        )}
      </button>
    )
  }

  const nodeDetail = (n: BoardNode) => (
    <>
      <p className="b-eyebrow">
        {n.current} · {n.keystone ? 'Keystone' : n.pool === 'stones' ? FOUNDATIONS[n.current] : 'Current'}
      </p>
      <h3 className="b-name">{n.name}</h3>
      <p>{n.pool === 'stones' ? tidePath[n.id][1] : n.text}</p>
      <dl>
        <dt>Cost</dt>
        <dd>{cost(n)}</dd>
        {n.req.length > 0 && (
          <>
            <dt>Needs</dt>
            <dd>{n.req.map((r) => BOARD[r].name).join(', ')}</dd>
          </>
        )}
        {n.excl !== undefined && (
          <>
            <dt>Excludes</dt>
            <dd className="b-down">{BOARD[n.excl].name}</dd>
          </>
        )}
      </dl>
      <p className={'cur-state' + (state(n) === 'locked' ? ' cur-why' : '')}>{stateText(n)}</p>
    </>
  )

  const skillDetail = (skill: Seated) => {
    const { name } = TECH[skill],
      seat = view.seats?.[skill] ?? freshSeat(),
      locked = gateText(skill)
    return (
      <>
        <p className="b-eyebrow">Technique</p>
        <h3 className="b-name">{name}</h3>
        {locked && <p className="cur-why">{locked}</p>}
        <h4 className="b-eyebrow">Variation</h4>
        {VARIATIONS.filter((v) => v.skill === skill).map((v) => {
          const queuedHere = ops.some((op) => 'skill' in op && op.skill === skill && op.v === v.index),
            owned = !v.index || (j.seats?.[skill]?.own ?? []).includes(v.index as 1 | 2),
            active = seat.v === v.index
          const reason = locked
            ? 'Not learned yet'
            : queuedHere || (active && owned)
              ? ''
              : !camp
                ? campWhy
                : owned
                  ? ''
                  : j.level < v.unlockLevel
                    ? `Opens at level ${v.unlockLevel}`
                    : pathPointsLeft(view) < VARIATION_COST
                      ? 'Not enough path points'
                      : ''
          return (
            <button
              key={v.index}
              type="button"
              className={'b-row cur-var' + (active ? ' on' : '')}
              aria-pressed={active}
              disabled={!!reason || (active && owned)}
              onClick={() => {
                if (queuedHere) return takeBack((op) => 'skill' in op && op.skill === skill && op.v === v.index)
                if (!owned) return take({ skill, v: v.index })
                const r = chooseVariation(j, skill, v.index)
                if (!r.ok) return setWhy(r.reason)
                done(`${name} · ${v.name}`)
              }}
            >
              <strong>{v.name}</strong>
              <em>{v.text}</em>
              <small>
                {queuedHere ? 'Pending · press to take back' : reason || (active ? 'Active' : owned ? 'Use' : `Unlock · ${VARIATION_COST} point`)}
              </small>
            </button>
          )
        })}
        {([0, 1] as const).map((slot) => {
          const gem = seat.sup[slot],
            shut = j.level < SEAT_SLOT_LEVEL[slot]
          const seatIt = (id: string | null) => {
            const r = seatGem(j, skill, slot, id)
            if (!r.ok) return setWhy(r.reason)
            setWhy('')
            done(id ? `${GEM_BY_ID[id].name} seated` : 'Gem returned to your pack')
          }
          return (
            <section key={slot} aria-label={`${name} support seat ${slot + 1}`}>
              <h4 className="b-eyebrow">
                Support seat {slot + 1}
                {shut ? ` · opens at level ${SEAT_SLOT_LEVEL[slot]}` : ''}
              </h4>
              {gem && (
                <button type="button" className="b-row cur-gem on" onClick={() => seatIt(null)}>
                  <strong>{GEM_BY_ID[gem]?.name}</strong>
                  <small>Remove</small>
                </button>
              )}
              {!shut && !locked && (
                <div className="cur-gems">
                  {gems
                    .filter((id) => id !== gem)
                    .map((id) => {
                      // the game's own refusal, asked on a copy
                      const r = seatGem(structuredClone({ level: j.level, seats: j.seats ?? {}, inventory: j.inventory }) as unknown as Journey, skill, slot, id),
                        art = stackArt(id)
                      return (
                        <button key={id} type="button" className="b-chip" disabled={!r.ok} title={r.ok ? undefined : r.reason} onClick={() => seatIt(id)}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- a static webp */}
                          {art && <img src={art.src} alt="" width={24} height={24} />}
                          {GEM_BY_ID[id].name}
                          <small>{r.ok ? `x${j.inventory[id]}` : r.reason}</small>
                        </button>
                      )
                    })}
                  {!gems.length && !gem && <p className="cur-none">No gems in your pack. Foes drop them.</p>}
                </div>
              )}
            </section>
          )
        })}
      </>
    )
  }

  return (
    <div className="cur b-skin">
      <header className="cur-head">
        <span className="cur-points">
          Path points <b>{pathPointsLeft(view)}</b>
          {pendingCost > 0 && <small>{pendingCost} pending</small>}
        </span>
        <span className="cur-note" role="status">
          {why || (ops.length ? 'Confirm to keep them; leaving drops them' : 'Levels give path points; courts and stories give sunstones')}
        </span>
        {ops.length > 0 ? (
          <>
            <button type="button" className="b-btn" onClick={() => setQueued([])}>
              Take back all
            </button>
            <button type="button" className="b-btn pri" onClick={confirm}>
              Confirm
            </button>
          </>
        ) : asking ? (
          <>
            <button type="button" className="b-btn" onClick={() => setAsking(false)}>
              Cancel
            </button>
            <button type="button" className="b-btn pri" onClick={reset}>
              Reset · {price ? `${price} guanín` : 'free'}
            </button>
          </>
        ) : (
          <button type="button" className="b-btn" disabled={!!resetWhy} title={resetWhy || 'Refunds path points and variations'} onClick={() => setAsking(true)}>
            Reset Currents{resetWhy ? ` · ${resetWhy}` : ` · ${price ? `${price} guanín` : 'free'}`}
          </button>
        )}
      </header>
      <nav className="cur-tabs" aria-label="Skill sections">
        {(['Techniques', ...CURRENTS] as const).map((t) => (
          <button
            key={t}
            type="button"
            className="b-chip"
            aria-pressed={tab === t}
            onClick={() => {
              setTab(t)
              setSel(t === 'Techniques' ? { skill: 'sunburst' } : null)
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      <div className="cur-body" data-tab={tab === 'Techniques' ? 'tech' : 'board'}>
        <section className="cur-techs" aria-label="Techniques">
          {SEATED_SKILLS.map((s) => technique(s as Seated))}
        </section>
        <div className="cur-board">
          {CURRENTS.map((c) => {
            const nodes = BOARD.filter((n) => n.current === c),
              owned = nodes.filter((n) => ownsNode(j, n.id)).length,
              why = new Set(nodes.map((n) => (ownsNode(j, n.id) ? '' : block(n)))),
              gate = why.size === 1 ? [...why][0] : '' // one lock for the whole column is said once, under its title
            return (
              <section key={c} className="cur-col" data-gate={!!gate || undefined} data-on={tab === c} style={{ '--pc': COLOR[c] } as CSSProperties} aria-label={c}>
                <h3>
                  <SpiralGlyph name={c.toLowerCase() as Lowercase<CurrentId>} />
                  {c}
                  <small>
                    {owned} / {nodes.length}
                    <span className="cur-word"> awakened</span>
                  </small>
                </h3>
                {gate && <p className="cur-gate cur-why">{gate}</p>}
                <h4 className="b-eyebrow">{FOUNDATIONS[c]} · sunstones</h4>
                {nodes.filter((n) => n.pool === 'stones').map(row)}
                <h4 className="b-eyebrow">Current · path points</h4>
                {nodes.filter((n) => n.pool === 'path').map(row)}
              </section>
            )
          })}
        </div>
        {sel && (
          <aside className="cur-detail" data-kind={'node' in sel ? 'node' : 'skill'} aria-label="Details">
            {'node' in sel ? nodeDetail(BOARD[sel.node]) : skillDetail(sel.skill)}
          </aside>
        )}
      </div>
    </div>
  )
}
