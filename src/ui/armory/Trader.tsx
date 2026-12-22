'use client'
// The market's Gear tab (spec 4.4): a six-piece rack, a restock, a paid War Cache and a sealed bundle per slot. Rules: forge.ts, craft.ts
import { useEffect, useRef, useState } from 'react'
import {
  BASES, BUNDLE_SLOTS, BASE_BY_ID, bundlePrice, buyBundle, buyCache, buyRack, cachePrice, rackPrice, restockCost, restockVendor, vendorRack,
  type ItemInstance, type Ok, type Slot,
} from '@/game/items'
import { equipGear, type Journey } from '@/game/journey'
import { Close } from '../Ornaments'
import { useModalFocus } from '../useModalFocus'
import { ItemIcon } from './ItemIcon'
import { ItemTile } from './ItemTile'
import { ItemTooltipCard, itemName, slotName } from './ItemTooltipCard'
import { RevealCard, useEscape, useReveal } from './WarCache'
import './loot.css'

const bundleName = (slot: Slot) => (slot === 'ring1' ? 'Ring' : slotName(slot))
// the shape wrapped in the bundle: a plain piece of that slot, drawn dark under the seal
const SHAPE = Object.fromEntries(
  BUNDLE_SLOTS.map((slot) => [slot, { uid: `bundle-${slot}`, baseId: BASES.find((b) => b.slot === slot)!.id, ilvl: 1, rarity: 'normal', affixes: [] } as ItemInstance]),
)

function BundleReveal({ j, item, done, onClose }: { j: Journey; item: ItemInstance; done: (msg?: string) => void; onClose: () => void }) {
  const box = useRef<HTMLElement>(null),
    [refused, setRefused] = useState('')
  useModalFocus(box)
  useEscape(onClose)
  const reveal = useReveal(item.uid, 1),
    need = BASE_BY_ID[item.baseId]?.reqLevel ?? 1
  return (
    <div className="cache-layer">
      <section ref={box} tabIndex={-1} className="cache-box bundle" role="dialog" aria-modal="true" aria-label="Sealed bundle">
        <header>
          <h2>Sealed bundle</h2>
          <p>Already in your bag.</p>
          <Close onClick={onClose} label="Close the bundle" />
        </header>
        {refused && (
          <p className="cache-refused" role="alert">
            {refused}
          </p>
        )}
        <div className="cache-cards">
          <RevealCard item={item} up={reveal.shown > 0} onSkip={reveal.skip}>
            <ItemTooltipCard item={item} j={j} />
            <div className="cache-actions">
              <button
                type="button"
                className="chr-btn pri"
                disabled={j.level < need}
                onClick={() => {
                  const r = equipGear(j, item)
                  if (!r.ok) return setRefused(r.reason)
                  done(`${itemName(item)} equipped`)
                  onClose()
                }}
              >
                {j.level < need ? `Needs level ${need}` : 'Equip now'}
              </button>
              <button type="button" className="chr-btn" onClick={onClose}>
                Keep in bag
              </button>
            </div>
          </RevealCard>
        </div>
      </section>
    </div>
  )
}

export function Trader({ j, done, onCache }: { j: Journey; done: (msg?: string) => void; onCache: () => void }) {
  const [sel, setSel] = useState(0),
    [refused, setRefused] = useState(''),
    [opened, setOpened] = useState<ItemInstance | null>(null)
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
      <section className="trd-bundles" aria-labelledby="trd-bundles-title">
        <h3 id="trd-bundles-title">Sealed bundles</h3>
        <p>One unseen piece for the slot you choose, at your level: magic, rare or, seldom, legendary.</p>
        <ul>
          {BUNDLE_SLOTS.map((slot) => {
            const price = bundlePrice(j.level, slot)
            return (
              <li key={slot}>
                <button
                  type="button"
                  className="trd-bundle"
                  disabled={j.gold < price}
                  onClick={() => {
                    const r = buyBundle(j, slot, Math.random)
                    if (!r.ok) return setRefused(r.reason)
                    setRefused('')
                    setOpened(r.item)
                    done(`${bundleName(slot)} bundle bought`)
                  }}
                >
                  <span className="trd-wrap" aria-hidden>
                    <ItemIcon item={SHAPE[slot]} size={64} />
                    {/* eslint-disable-next-line @next/next/no-img-element -- the wax seal */}
                    <img src="/ui/kit/sun.webp" alt="" width={30} />
                  </span>
                  <b>{bundleName(slot)}</b>
                  <small>{price} guanín</small>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      {opened && <BundleReveal j={j} item={opened} done={done} onClose={() => setOpened(null)} />}
    </div>
  )
}
