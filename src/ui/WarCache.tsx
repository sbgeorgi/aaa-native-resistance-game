// War Cache reveal (spec 6, MOCKUP_B "Loot"): three cards, one is kept and the other two break into tidestones. Sits over the backpack,
// storage and market panels while a cache waits, so a trial boss and the trader's sale both reach it.
import { useEffect, useRef, useState } from 'react'
import { claimCache, CACHE_CARDS, SALVAGE_TIDESTONES, BASE_BY_ID, type ItemInstance } from '@/game/items'
import { equipGear, has, type Journey } from '@/game/journey'
import { weapons } from '@/game/catalog'
import { ItemTooltipCard, itemName } from './armory/ItemTooltipCard'
import './loot-b.css'

// Why the card cannot be worn right away ('' = it can): the same two gates as the character screen
function wearLock(j: Journey, it: ItemInstance) {
  const base = BASE_BY_ID[it.baseId]
  if (!base) return 'Unknown item'
  if (j.level < base.reqLevel) return `Needs level ${base.reqLevel}`
  const school = base.weaponSchool
  return school !== undefined && !has(j, weapons[school].requires) ? `${weapons[school].name} locked · ${weapons[school].hint}` : ''
}

export function WarCache({ j, done }: { j: Journey; done: (msg: string) => void }) {
  const [later, setLater] = useState(false),
    [why, setWhy] = useState(''),
    box = useRef<HTMLDivElement>(null)
  const cards = (j.cache ?? []).slice(0, CACHE_CARDS),
    open = cards.length > 0 && !later
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => box.current?.focus()) // after the panel has taken focus on its own mount
    return () => clearTimeout(t)
  }, [open])
  if (!cards.length) return null
  if (later)
    return (
      <button type="button" className="war-reopen" onClick={() => setLater(false)}>
        War Cache waiting · choose a card
      </button>
    )
  const claim = (k: number, wear: boolean) => {
    const card = cards[k],
      r = claimCache(j, k)
    if (!r.ok) return setWhy(r.reason)
    setWhy('')
    if (wear) equipGear(j, card)
    done(`${itemName(card)} ${wear ? 'equipped' : 'taken'}`)
  }
  return (
    <div ref={box} tabIndex={-1} className="war-cache b-skin" role="dialog" aria-label="War Cache">
      <header>
        <h3>War Cache</h3>
        <span role="status">{why || 'Keep one. The other two break into tidestones.'}</span>
        <small className="war-hint">
          <kbd className="b-key">Alt</kbd> tiers
        </small>
        <button type="button" className="b-btn" onClick={() => setLater(true)}>
          Return
        </button>
      </header>
      <ul>
        {cards.map((card, k) => {
          const lock = wearLock(j, card),
            shards = cards.reduce((n, c, i) => n + (i === k ? 0 : SALVAGE_TIDESTONES[c.rarity]), 0)
          return (
            <li key={card.uid}>
              <div className="war-card">
                <ItemTooltipCard item={card} j={j} />
              </div>
              <div className="war-actions">
                <small>{lock || `Others give ${shards} tidestones`}</small>
                <button type="button" className="b-btn" aria-label={`Take ${itemName(card)}`} onClick={() => claim(k, false)}>
                  Take
                </button>
                <button type="button" className="b-btn pri" aria-label={`Equip ${itemName(card)} now`} disabled={!!lock} title={lock || undefined} onClick={() => claim(k, true)}>
                  Equip now
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
