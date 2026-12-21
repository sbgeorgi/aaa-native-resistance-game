// The Currents board (ITEMIZATION_SPEC 6): technique cards with variations and support seats, and four Currents.
// Sunstone nodes 0-16 buy as the old Tide Path did; nodes 17+ cost path points. Wide screens show everything, narrow ones one view at a time.
import { useState } from 'react'
import { Anchor, CloudLightning, Lock, Sun, Waves } from 'lucide-react'
import { items, tidePath } from '@/game/catalog'
import type { Engine } from '@/game/engine'
import type { Journey } from '@/game/journey'
import { respecCost } from '@/game/items/forge'
import { GEM_BY_ID } from '@/game/items/data'
import {
  allocateNode, BOARD, chooseVariation, CURRENTS, FOUNDATIONS, freshSeat, nodeBlock, ownsNode, pathPointsLeft, pathPointsSpent,
  respecCurrents, seatGem, SEATED_SKILLS, SEAT_SLOT_LEVEL, SKILL_GATE, supportMod, SUPPORTS, VARIATION_COST, VARIATIONS,
  type CurrentId, type Ok, type SkillId,
} from '@/game/skills'
import { stoneBlock } from '@/game/ui-rules'
import { uiAttr } from './direction'
import { StackIcon } from './armory/ItemIcon'
import './currents.css'

const SKILL_NAME: Partial<Record<SkillId, string>> = { sunburst: 'Sunburst', call: 'Conch call', storm: 'Unbound storm', vision: 'Spirit vision' }
const SKILL_LOCK: Partial<Record<SkillId, string>> = {
  sunburst: 'Complete Dawn Court', call: 'Complete Council Fire', storm: 'Complete The Herald of the Storm', vision: 'Complete The Tide Answers',
}
const GLYPH = { Wave: Waves, Sun, Storm: CloudLightning, Sea: Anchor } as const
type View = 'Techniques' | CurrentId
const stonePrice = (n: number) => tidePath[n][2]

export function CurrentsBoard({ j, game, done }: { j: Journey; game: Engine; done: (msg?: string) => void }) {
  const [view, setView] = useState<View>('Techniques'),
    [picking, setPicking] = useState(''), // 'skill:slot' of the open gem picker
    [confirm, setConfirm] = useState(false)
  const atCamp = game.sim.atCamp,
    left = pathPointsLeft(j),
    cost = respecCost(j.level),
    respecWhy = !pathPointsSpent(j) ? 'Nothing to refund' : !atCamp ? 'Rest beside a camp fire to respec' : j.gold < cost ? `Needs ${cost} guanín` : ''
  const run = (r: Ok, msg: string) => done(r.ok ? msg : r.reason)

  const skillCard = (skill: SkillId) => {
    const lock = j.flags?.includes(SKILL_GATE[skill] as string) ? '' : SKILL_LOCK[skill]!,
      seat = j.seats?.[skill] ?? freshSeat()
    return (
      <section key={skill} className="cur-skill" data-locked={lock ? '' : undefined} aria-label={SKILL_NAME[skill]}>
        <h3>
          {lock && <Lock aria-hidden />}
          {SKILL_NAME[skill]}
        </h3>
        {lock && <p className="cur-why">{lock}</p>}
        {VARIATIONS.filter((v) => v.skill === skill).map((v) => {
          const active = !lock && seat.v === v.index,
            owned = !v.index || seat.own.includes(v.index as 1 | 2),
            why = lock
              ? 'Locked'
              : active
                ? 'Active'
                : owned
                  ? atCamp ? '' : 'Swap at a camp fire'
                  : j.level < v.unlockLevel ? `Opens at level ${v.unlockLevel}` : left < VARIATION_COST ? 'Needs 1 path point' : ''
          return (
            <button
              key={v.index}
              className="cur-var"
              aria-pressed={active}
              disabled={!!why}
              onClick={() => run(chooseVariation(j, skill, v.index), `${v.name} active`)}
            >
              <strong>{v.name}</strong>
              <em>{v.text}</em>
              <small>{why || (owned ? 'Swap to this' : `Learn · ${VARIATION_COST} path point`)}</small>
            </button>
          )
        })}
        {!lock && (
          <div className="cur-seats">
            {([0, 1] as const).map((slot) => {
              const id = seat.sup[slot],
                gem = id ? GEM_BY_ID[id] : null,
                closed = j.level < SEAT_SLOT_LEVEL[slot],
                key = `${skill}:${slot}`
              return (
                <button
                  key={slot}
                  className="cur-seat"
                  disabled={closed}
                  aria-expanded={picking === key}
                  onClick={() => setPicking(picking === key ? '' : key)}
                >
                  {id && <StackIcon id={id} size={28} />}
                  <span>
                    {closed ? `Seat ${slot + 1} opens at level ${SEAT_SLOT_LEVEL[slot]}` : id && gem ? `${items[id]?.name ?? id} · ${SUPPORTS[gem.kind].name}` : `Seat ${slot + 1} · empty`}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {!lock && picking.startsWith(skill + ':') && gemPicker(skill, +picking.split(':')[1] as 0 | 1)}
      </section>
    )
  }

  const gemPicker = (skill: SkillId, slot: 0 | 1) => {
    const seat = j.seats?.[skill] ?? freshSeat(),
      other = seat.sup[slot ? 0 : 1],
      gems = Object.keys(j.inventory).filter((id) => GEM_BY_ID[id] && j.inventory[id] > 0)
    const put = (id: string | null, msg: string) => {
      const r = seatGem(j, skill, slot, id)
      if (r.ok) setPicking('')
      run(r, msg)
    }
    return (
      <div className="cur-gems" role="group" aria-label={`Support gems for seat ${slot + 1}`}>
        {seat.sup[slot] && (
          <button onClick={() => put(null, 'Gem returned to your bag')}>
            <strong>Take the gem out</strong>
          </button>
        )}
        {gems.map((id) => {
          const gem = GEM_BY_ID[id],
            why = !supportMod(id, skill)
              ? `Does nothing for ${SKILL_NAME[skill]}`
              : other && GEM_BY_ID[other]?.kind === gem.kind ? 'One gem of a kind per seat' : ''
          return (
            <button key={id} disabled={!!why} onClick={() => put(id, `${items[id]?.name ?? id} seated`)}>
              <StackIcon id={id} size={28} />
              <strong>
                {items[id]?.name ?? id} × {j.inventory[id]}
              </strong>
              <em>{why || SUPPORTS[gem.kind].text}</em>
            </button>
          )
        })}
        {!gems.length && <p className="cur-why">No gems in your bag yet.</p>}
      </div>
    )
  }

  const pillar = (current: CurrentId) => {
    const nodes = BOARD.filter((n) => n.current === current),
      Glyph = GLYPH[current]
    const button = (id: number) => {
      const n = BOARD[id],
        owned = ownsNode(j, id),
        stone = n.pool === 'stones',
        block = owned ? '' : stone ? stoneBlock(j, id) : nodeBlock(j, id),
        price = stone ? `${stonePrice(id)} sunstone${stonePrice(id) > 1 ? 's' : ''}` : `${n.cost} path point${n.cost > 1 ? 's' : ''}`
      return (
        <button
          key={id}
          className={owned ? 'cur-node unlocked' : 'cur-node'}
          data-keystone={n.keystone || undefined}
          data-open={!owned && !block ? '' : undefined}
          disabled={owned || !!block || (stone && j.stones < stonePrice(id))}
          onClick={() => {
            if (!stone) return run(allocateNode(j, id), `${n.name} unlocked`)
            j.stones -= stonePrice(id)
            j.tidePath.push(id)
            done(n.name + ' unlocked')
          }}
        >
          <strong>{n.name}</strong>
          <em>{n.text}</em>
          {n.excl !== undefined && <i>Keystone · excludes {BOARD[n.excl].name}</i>}
          <small>{owned ? 'Learned' : block ? `${block} · ${price}` : price}</small>
        </button>
      )
    }
    return (
      <section key={current} className="cur-pillar" data-current={current} data-on={view === current} aria-label={`${current} current`}>
        <header>
          <span className="cur-medal" aria-hidden>
            <Glyph />
          </span>
          <h3>{current}</h3>
          <small>
            {nodes.filter((n) => ownsNode(j, n.id)).length} / {nodes.length} awakened
          </small>
        </header>
        <h4>{FOUNDATIONS[current]} · sunstones</h4>
        {nodes.filter((n) => n.pool === 'stones').map((n) => button(n.id))}
        <h4>{current} · path points</h4>
        {nodes.filter((n) => n.pool === 'path').map((n) => button(n.id))}
      </section>
    )
  }

  return (
    <div className="currents" {...uiAttr('skills')}>
      <div className="cur-head">
        <p>
          <b>{left}</b> path point{left === 1 ? '' : 's'} · <b>{j.stones}</b> sunstone{j.stones === 1 ? '' : 's'}
        </p>
        <div className="cur-respec">
          <button
            disabled={!!respecWhy}
            onClick={() => {
              if (!confirm) return setConfirm(true)
              setConfirm(false)
              run(respecCurrents(j), 'Path points and variations refunded')
            }}
            onBlur={() => setConfirm(false)}
          >
            {confirm ? 'Confirm respec' : `Respec · ${cost ? `${cost} guanín` : 'free below level 20'}`}
          </button>
          {respecWhy && <small>{respecWhy}</small>}
        </div>
      </div>
      <div className="cur-tabs" role="group" aria-label="Tide Path views">
        {(['Techniques', ...CURRENTS] as View[]).map((v) => (
          <button key={v} data-current={v} aria-pressed={view === v} onClick={() => setView(v)}>
            {v}
          </button>
        ))}
      </div>
      <div className="cur-board">
        <div className="cur-skills" data-on={view === 'Techniques'}>
          {SEATED_SKILLS.map(skillCard)}
        </div>
        {CURRENTS.map(pillar)}
      </div>
    </div>
  )
}
