'use client'
// War Caches (pick one of three) and the harbor trader's gear rack. The rules live in game/items/rewards.ts.
import './character.css'
import { useState } from 'react'
import {
  SALVAGE_TIDESTONES, aggregateStats, buyCache, buyRack, cachePrice, rackPrice, restockPrice, restockRack, takeCard, vendorOf, vendorRack, type Ok,
} from '@/game/items'
import type { Journey } from '@/game/journey'
import { useDialog } from './ForgeBench'
import { ItemTile } from './ItemTile'
import { ItemTooltipCard, itemName } from './ItemTooltipCard'

type Props = { j: Journey; done: (msg?: string) => void; note: (message: string) => void }

export function CachePop({ j, done, note, onClose }: Props & { onClose: () => void }) {
  const ref = useDialog(onClose)
  const caches = j.caches ?? [],
    cards = caches[0] ?? [],
    spare = cards.reduce((s, it) => s + SALVAGE_TIDESTONES[it.rarity], 0)
  return (
    <div className="chr-pop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cache" role="dialog" aria-modal="true" aria-labelledby="cache-title" tabIndex={-1} ref={ref}>
        <header>
          <h3 id="cache-title">War Cache{caches.length > 1 ? ` · 1 of ${caches.length}` : ''}</h3>
          <span className="chr-meta">Keep one. The other two become tidestones.</span>
          <button type="button" className="chr-btn" onClick={onClose}>
            Later
          </button>
        </header>
        <div className="cache-cards">
          {cards.map((it, i) => (
            <div key={it.uid}>
              <button
                type="button"
                className="chr-btn pri"
                aria-label={`Keep ${itemName(it)}`}
                onClick={() => {
                  const r = takeCard(j, i)
                  if (!r.ok) return note(r.reason ?? 'Cannot take it')
                  done(`${itemName(it)} kept · +${spare - SALVAGE_TIDESTONES[it.rarity]} tidestones`)
                  if (caches.length < 2) onClose()
                }}
              >
                Keep
              </button>
              <ItemTooltipCard item={it} j={j} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function GearTrader({ j, done, note }: Props) {
  const [sel, setSel] = useState(0)
  const rack = vendorRack(j),
    sold = vendorOf(j).sold,
    it = sold.includes(sel) ? undefined : rack[sel]
  const act = (r: Ok, msg: string) => (r.ok ? done(msg) : note(r.reason ?? 'Cannot trade'))
  const buy = (i: number) => act(buyRack(j, i), `${itemName(rack[i])} bought`)
  return (
    <div className="vlt trd">
      <section>
        <h3>
          <span>On the rack</span>
          <span className="chr-meta">New stock after each mission</span>
        </h3>
        <div className="chr-gridbox">
          <div className="chr-grid">
            {rack.map((x, i) =>
              sold.includes(i) ? (
                <div key={x.uid} className="chr-tile chr-empty" aria-label="Sold" />
              ) : (
                <ItemTile key={x.uid} item={x} j={j} selected={sel === i} onClick={() => setSel(i)} onDoubleClick={() => buy(i)} />
              ),
            )}
          </div>
        </div>
        <div className="trd-row">
          <button type="button" className="chr-btn" disabled={j.gold < restockPrice(j)} onClick={() => act(restockRack(j), 'New stock laid out')}>
            Restock · {restockPrice(j)} guanín
          </button>
          <button type="button" className="chr-btn" disabled={j.gold < cachePrice(j)} title="Three items; you keep one. Open it on the Character tab." onClick={() => act(buyCache(j, aggregateStats(j).stats.magicFind, Math.random), 'War Cache bought. Open it on the Character tab.')}>
            War Cache · {cachePrice(j)} guanín
          </button>
        </div>
      </section>
      <aside className="vlt-side">
        {it ? (
          <>
            <button type="button" className="chr-btn pri" disabled={j.gold < rackPrice(it)} onClick={() => buy(sel)}>
              Buy · {rackPrice(it)} guanín
            </button>
            <ItemTooltipCard item={it} j={j} />
          </>
        ) : (
          <p className="chr-meta">Select a piece to see it and its price.</p>
        )}
      </aside>
    </div>
  )
}
