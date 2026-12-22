'use client'
// The market's Gear tab (spec 4.4): a six-piece rack, a restock and a paid War Cache. All rules live in forge.ts
import { useEffect, useState } from 'react'
import { buyCache, buyRack, cachePrice, rackPrice, restockCost, restockVendor, vendorRack, type Ok } from '@/game/items'
import type { Journey } from '@/game/journey'
import { ItemTile } from './ItemTile'
import { ItemTooltipCard, itemName } from './ItemTooltipCard'
import './loot.css'

export function Trader({ j, done, onCache }: { j: Journey; done: (msg?: string) => void; onCache: () => void }) {
  const [sel, setSel] = useState(0),
    [refused, setRefused] = useState('')
  // the first rack stores its seed on the journey, so it has to be saved
  const [fresh] = useState(() => (j.vendor as { seed?: number } | undefined)?.seed === undefined)
  useEffect(() => {
    if (fresh) done()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount: done is a new function every render
  }, [fresh])
  const rack = vendorRack(j, j.vendor?.restocks ?? 0),
    taken = j.vendor?.taken ?? [],
    item = rack[sel],
    waiting = !!j.cache?.length
  const run = (r: Ok, ok: string) => {
    if (!r.ok) return setRefused(r.reason)
    setRefused('')
    done(ok)
  }
  return (
    <div className="trd">
      <div className="trd-acts">
        <button
          type="button"
          className="chr-btn pri"
          disabled={!waiting && j.gold < cachePrice(j)}
          onClick={() => {
            if (waiting) return onCache()
            const r = buyCache(j, Math.random)
            run(r, 'War Cache bought')
            if (r.ok) onCache()
          }}
        >
          {waiting ? 'Open the waiting War Cache' : `War Cache, keep one of three · ${cachePrice(j)} guanín`}
        </button>
        <button type="button" className="chr-btn" disabled={j.gold < restockCost(j)} onClick={() => run(restockVendor(j), 'Fresh goods on the rack')}>
          Restock · {restockCost(j)} guanín
        </button>
      </div>
      <ul className="trd-rack" aria-label="Gear for sale">
        {rack.map((it, i) => (
          <li key={it.uid} className={taken.includes(i) ? 'sold' : undefined}>
            <ItemTile
              item={it}
              j={j}
              selected={sel === i}
              aria-pressed={sel === i}
              onClick={() => {
                setSel(i)
                setRefused('')
              }}
            />
            <span>{taken.includes(i) ? 'Sold' : `${rackPrice(it)} guanín`}</span>
          </li>
        ))}
      </ul>
      <div className="trd-detail">
        <ItemTooltipCard item={item} j={j} />
        <button
          type="button"
          className="chr-btn pri"
          disabled={taken.includes(sel) || j.gold < rackPrice(item)}
          onClick={() => run(buyRack(j, sel), `Bought ${itemName(item)}`)}
        >
          {taken.includes(sel) ? 'Sold' : `Buy · ${rackPrice(item)} guanín`}
        </button>
        {refused && (
          <p className="cache-refused" role="alert">
            {refused}
          </p>
        )}
      </div>
    </div>
  )
}
