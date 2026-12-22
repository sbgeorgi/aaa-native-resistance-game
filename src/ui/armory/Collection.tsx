'use client'
// The relic and set log: every unique, mythic and set piece as a wall niche, found ones lit and unfound ones in silhouette.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { BASE_BY_ID, RARITY_COLORS, SET_BY_ID, UNIQUE_BY_ID, SLOTS, type JourneyLike, type Slot, setIdOf } from '@/game/items'
import { RELICS, RELIC_SETS, syncFound, wornPieces, type Relic } from '@/game/items/collection'
import { modText, procText } from '@/game/items/labels'
import { HOOK_TEXT, itemName, slotName } from './ItemTooltipCard'
import { Item3DViewer } from './Item3DViewer'
import { ItemIcon } from './ItemIcon'
import { useDialog } from './ForgeBench'

type Only = 'all' | 'found' | 'missing'
const ONLY: readonly [Only, string][] = [['all', 'All'], ['found', 'Found'], ['missing', 'Missing']]
const slotLabel = (s: Slot) => (s === 'ring1' ? 'Ring' : slotName(s))

// A niche asks for its picture only when it comes near the view: the shared renderer draws one per frame
function Niche({ relic, has, gate, onOpen }: { relic: Relic; has: boolean; gate: boolean; onOpen: (r: Relic, from: HTMLElement) => void }) {
  const ref = useRef<HTMLLIElement>(null),
    [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), {
      root: el.closest('.pack-scroll'),
      rootMargin: '240px',
    })
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  const body = (
    <>
      <span className="relic-art">{near && <ItemIcon item={relic.item} size={104} />}</span>
      <strong>{has ? itemName(relic.item) : 'Not found'}</strong>
      <small>{slotLabel(relic.slot)}</small>
      {!has && gate && <em>{relic.at}</em>}
    </>
  )
  const cls = `relic${has ? '' : ' missing'}${relic.mythic ? ' mythic' : ''}`,
    style = { '--rc': RARITY_COLORS[relic.item.rarity].hex } as CSSProperties
  return (
    <li ref={ref}>
      {has ? (
        <button type="button" className={cls} style={style} onClick={(e) => onOpen(relic, e.currentTarget)}>
          {body}
        </button>
      ) : (
        <div className={cls} style={style}>
          {body}
        </div>
      )}
    </li>
  )
}

function Detail({ relic, onClose }: { relic: Relic; onClose: () => void }) {
  const ref = useDialog(onClose),
    { item } = relic,
    unique = item.uniqueId ? UNIQUE_BY_ID[item.uniqueId] : undefined,
    set = SET_BY_ID[setIdOf(item) ?? ''], // a cowrie unique counts toward its set
    name = itemName(item)
  const lines = unique
    ? [
        ...unique.mods.map((m) => modText(m) + (m.lo !== undefined && m.lo !== m.hi ? ` (rolls ${m.lo}–${m.hi})` : '')),
        ...(unique.signature ? [unique.signature] : []),
        ...(unique.procs ?? []).map(procText),
        ...(unique.hook ? [HOOK_TEXT[unique.hook]] : []),
      ]
    : []
  return (
    <div className="relic-pop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={name} tabIndex={-1} ref={ref} style={{ '--rc': RARITY_COLORS[item.rarity].hex } as CSSProperties}>
        <Item3DViewer item={item} height={260} />
        <h3>{name}</h3>
        <small>
          {relic.mythic ? 'Mythic' : set ? `${set.name} set` : 'Unique'} · {slotLabel(relic.slot)} · {BASE_BY_ID[item.baseId].name}
        </small>
        {lines.map((l, i) => (
          <p key={i}>{l}</p>
        ))}
        {(unique?.text ?? set?.text) && <p className="lore">{unique?.text ?? set?.text}</p>}
        <p className="from">{relic.from}</p>
        <button type="button" className="chr-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

export function Collection({ j }: { j: JourneyLike }) {
  syncFound(j) // idempotent and cheap; before the first count, and again if another save arrives while the tab is up
  const [only, setOnly] = useState<Only>('all'),
    [slot, setSlot] = useState<'all' | Slot>('all'),
    [open, setOpen] = useState<Relic | null>(null),
    opener = useRef<HTMLElement | null>(null)
  const found = new Set(j.foundUniques),
    show = (r: Relic) => (slot === 'all' || r.slot === slot) && (only === 'all' || found.has(r.key) === (only === 'found')),
    have = (list: readonly Relic[]) => list.filter((r) => found.has(r.key)).length
  const onOpen = (r: Relic, from: HTMLElement) => {
    opener.current = from
    setOpen(r)
  }
  const grid = (list: readonly Relic[], gate = true) => (
    <ul className="relic-grid">
      {list.map((r) => (
        <Niche key={r.key} relic={r} has={found.has(r.key)} gate={gate} onOpen={onOpen} />
      ))}
    </ul>
  )
  const groups = [
    ['Mythic relics', RELICS.filter((r) => r.mythic)],
    ['Unique relics', RELICS.filter((r) => !r.mythic)],
  ] as const
  const sets = RELIC_SETS.filter((s) => s.pieces.some(show)),
    pieces = RELIC_SETS.flatMap((s) => s.pieces)
  return (
    <div className="relics">
      <div className="relics-bar" inert={!!open}>
        <div role="group" aria-label="Show">
          {ONLY.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={only === id} onClick={() => setOnly(id)}>
              {label}
            </button>
          ))}
        </div>
        <select aria-label="Slot" value={slot} onChange={(e) => setSlot(e.target.value as 'all' | Slot)}>
          <option value="all">All slots</option>
          {SLOTS.filter((s) => s !== 'ring2').map((s) => (
            <option key={s} value={s}>
              {slotLabel(s)}
            </option>
          ))}
        </select>
      </div>
      <div inert={!!open}>
        {groups.map(([title, list]) => {
          const shown = list.filter(show),
            shared = new Set(list.map((r) => r.at)).size === 1 // said once above, not under every niche
          return (
            !!shown.length && (
              <section key={title}>
                <h3 className="relics-head">
                  {title}
                  <b>
                    {have(list)} / {list.length}
                  </b>
                </h3>
                <p className="relics-note">
                  {list[0].mythic ? 'Bosses drop these' : 'Any foe drops these'}
                  {shared && ` · ${list[0].at}`}
                </p>
                {grid(shown, !shared)}
              </section>
            )
          )
        })}
        {!!sets.length && (
          <>
            <h3 className="relics-head">
              Set pieces
              <b>
                {have(pieces)} / {pieces.length}
              </b>
            </h3>
            <p className="relics-note">Any foe drops these</p>
          </>
        )}
        {sets.map(({ set, pieces: list }) => {
          const worn = wornPieces(j, set.id),
            bonuses = (
              [
                [2, set.twoPiece.map(modText).join(', ')],
                [3, set.threePiece.map(modText).join(', ')],
                [4, (set.fourPiece ?? []).map(modText).join(', ')],
                [5, (set.fivePiece ?? []).map(modText).join(', ')],
                [list.length, (set.capstone ?? []).map(procText).join(' '), 'Full set'],
              ] as const
            ).filter(([, text]) => text)
          return (
            <section key={set.id} className="relic-set" style={{ '--n': list.filter(show).length } as CSSProperties}>
              <h4>
                {set.name}
                <b>
                  {have(list)} / {list.length} found · {worn} worn
                </b>
              </h4>
              {grid(list.filter(show))}
              <ul className="relic-bonus">
                {bonuses.map(([n, text, label], i) => (
                  <li key={i} className={worn >= n ? 'lit' : ''}>
                    <b>
                      {worn >= n ? '◆' : '◇'} {label ?? `${n} worn`}
                    </b>
                    {text}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
        {!sets.length && !groups.some(([, list]) => list.some(show)) && <p className="relics-none">Nothing here yet.</p>}
      </div>
      {open && (
        <Detail
          relic={open}
          onClose={() => {
            setOpen(null)
            const back = opener.current
            requestAnimationFrame(() => back?.focus()) // the list is inert until the dialog is gone
          }}
        />
      )}
    </div>
  )
}
