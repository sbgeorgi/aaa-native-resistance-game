'use client'
// The market's gear trader (spec 4.4, mockup A "Vendor"): a six-piece rack, a restock and the War Cache. All rules live in forge.ts.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { RARITY_COLORS, buyCache, buyRack, cachePrice, rackPrice, restockCost, restockVendor, rollRarity, vendorRack, type Ok, type Rarity } from '@/game/items'
import { STASH_MAX } from '@/game/items/migrate'
import type { VendorState } from '@/game/items/types'
import type { Journey } from '@/game/journey'
import { LEGENDARY_CHANCE, LEGENDARY_MIN_ILVL, bandOf } from '@/game/progression'
import { uiAttr } from '../direction'
import { gearArt } from './art'
import { ItemTile } from './ItemTile'
import { ItemTooltipCard, cap, itemName } from './ItemTooltipCard'
import { LuckBar } from './LuckBar'
import { WarCache } from './WarCache'
import './trader.css'

const DRAWS = 500
// What one War Cache card can be, in percent: the vendor cache rolls the elite row at level + 0..3 (forge.ts openCache).
// Sampled through rollRarity itself, so a rarity that is not legal yet shows 0 the way the roll treats it.
// shortcut: the level cap 73 is forge.ts VENDOR_ILVL_CAP, not exported; export it if it ever changes.
// the three face-down cards of a War Cache: one weapon, one helm, one shield from the painted set
const CACHE_ART = ['jawbreaker_macana', 'sunfire_crown', 'bulwark_cemi'].map((uniqueId) => gearArt({ baseId: '', uniqueId })!.src)

export function cacheOdds(level: number): Array<[Rarity, number]> {
  const band = bandOf(level),
    tally: Partial<Record<Rarity, number>> = {},
    add = (r: Rarity, n: number) => (tally[r] = (tally[r] ?? 0) + n)
  for (let d = 0; d < 4; d++) {
    const ilvl = Math.min(73, level + d),
      legend = ilvl >= LEGENDARY_MIN_ILVL ? LEGENDARY_CHANCE.elite : 0
    for (let k = 0; k < DRAWS; k++) {
      const r = rollRarity('elite', 0, ilvl, 'amulet', () => (k + 0.5) / DRAWS, undefined, band) as Rarity
      if (r !== 'rare') add(r, 1)
      else {
        add('rare', 1 - legend)
        add('legendary', legend)
      }
    }
  }
  return (Object.keys(RARITY_COLORS) as Rarity[]).filter((r) => tally[r]).map((r) => [r, (100 * tally[r]!) / (4 * DRAWS)])
}
const pct = (n: number) => `${n >= 1 ? Math.round(n) : n.toFixed(1)}%`

export function Trader({ j, done }: { j: Journey; done: (msg?: string) => void }) {
  // the first vendorRack call stores the rack's seed on the journey: it has to be saved
  const [fresh] = useState(() => (j.vendor as VendorState | undefined)?.seed === undefined)
  const [sel, setSel] = useState(0)
  const [msg, setMsg] = useState('')
  const [cache, setCache] = useState(false)
  const detail = useRef<HTMLElement>(null)
  useEffect(() => {
    if (fresh) done()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount: done is a new function every render
  }, [fresh])
  const odds = useMemo(() => cacheOdds(j.level), [j.level])

  const rack = vendorRack(j, j.vendor?.restocks ?? 0),
    taken = j.vendor?.taken ?? [],
    item = rack[sel],
    price = rackPrice(item),
    restock = restockCost(j),
    crate = cachePrice(j),
    waiting = !!j.cache?.length
  const short = (n: number) => (j.gold < n ? `Needs ${n - j.gold} more guanín` : undefined)
  const why = taken.includes(sel) ? 'Sold' : (short(price) ?? (j.stash.length >= STASH_MAX ? 'The bag is full' : undefined))

  function run(r: Ok, ok: string) {
    if (!r.ok) return setMsg(cap(r.reason) + '.')
    setMsg('')
    done(ok)
  }
  function pick(i: number) {
    setSel(i)
    setMsg('')
    detail.current?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="trd" {...uiAttr('vendor')}>
      <section className="trd-cache" aria-label="War Cache">
        <span className="trd-stones" aria-hidden>
          {CACHE_ART.map((src) => (
            <i key={src}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a static matted webp from /public, like ItemIcon */}
              <img src={src} alt="" draggable={false} decoding="async" />
            </i>
          ))}
        </span>
        <div className="trd-odds">
          <h3 className="a-title">War Cache</h3>
          <p>
            Three face-down pieces, keep one. Each card:{' '}
            {odds.map(([r, n]) => (
              <Fragment key={r}>
                <span style={{ color: RARITY_COLORS[r].hex }}>
                  {RARITY_COLORS[r].label} {pct(n)}
                </span>{' '}
              </Fragment>
            ))}
          </p>
        </div>
        <div className="trd-acts">
          {waiting ? (
            <button type="button" className="primary" onClick={() => setCache(true)}>
              Open the waiting War Cache
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              disabled={!!short(crate)}
              onClick={() => {
                const r = buyCache(j, Math.random)
                run(r, 'War Cache bought')
                if (r.ok) setCache(true)
              }}
            >
              Buy a War Cache · {crate} guanín
            </button>
          )}
          {!waiting && short(crate) && <small className="trd-why">{short(crate)}</small>}
          <button type="button" className="secondary" disabled={!!short(restock)} onClick={() => run(restockVendor(j), 'The rack is restocked')}>
            Restock the rack · {restock} guanín
          </button>
          {short(restock) && <small className="trd-why">{short(restock)}</small>}
        </div>
      </section>

      <ul className="trd-rack" aria-label="Gear for sale">
        {rack.map((it, i) => {
          const sold = taken.includes(i)
          return (
            <li key={i} className={sel === i ? 'on' : undefined}>
              <ItemTile item={it} j={j} size={120} selected={sel === i} dim={sold} aria-pressed={sel === i} onClick={() => pick(i)} />
              <span className="trd-name" style={{ color: RARITY_COLORS[it.rarity].hex }}>
                {itemName(it)}
              </span>
              <span className="trd-price">{sold ? 'Sold' : `${rackPrice(it)} guanín`}</span>
            </li>
          )
        })}
      </ul>

      <aside className="trd-detail" ref={detail} aria-label="Selected piece">
        <ItemTooltipCard item={item} j={j} equipped={false} hints={[]} />
        <button type="button" className="primary trd-buy" disabled={!!why} onClick={() => run(buyRack(j, sel), `Bought ${itemName(item)}`)}>
          Buy this piece
        </button>
        {why && <p className="trd-why">{why}</p>}
        {msg && (
          <p className="trd-why" role="alert">
            {msg}
          </p>
        )}
      </aside>

      <LuckBar j={j} />
      {cache && <WarCache j={j} done={done} onClose={() => setCache(false)} />}
    </div>
  )
}
