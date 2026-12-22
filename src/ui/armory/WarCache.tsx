'use client'
// The War Cache reveal (ITEMIZATION_SPEC 7, mockup A "Loot"): the first three cards of j.cache, one to keep.
// Mounted by Panels (panel 'cache', the game screen) and by the vendor after a cache purchase.
import { useRef, useState, type CSSProperties } from 'react'
import { BASE_BY_ID, claimCache, RARITY_COLORS, SALVAGE_TIDESTONES, type ItemInstance } from '@/game/items'
import { equipGear, type Journey } from '@/game/journey'
import { Close } from '../Ornaments'
import { uiAttr } from '../direction'
import { useModalFocus } from '../useModalFocus'
import { ItemTooltipCard, itemName } from './ItemTooltipCard'
import './loot.css'

export function WarCache({ j, done, onClose }: { j: Journey; done: (msg?: string) => void; onClose: () => void }) {
  const box = useRef<HTMLElement>(null),
    [refused, setRefused] = useState('')
  useModalFocus(box)
  const cards = (j.cache ?? []).slice(0, 3),
    waiting = (j.cache?.length ?? 0) - cards.length
  if (!cards.length) return null
  // every card not picked turns into tidestones
  const rest = (i: number) => cards.reduce((n, c, k) => (k === i ? n : n + SALVAGE_TIDESTONES[c.rarity]), 0)
  const claim = (item: ItemInstance, i: number, equip: boolean) => {
    const r = claimCache(j, i)
    if (!r.ok) {
      setRefused(r.reason)
      return done(r.reason)
    }
    setRefused('')
    const worn = equip && equipGear(j, item).ok
    done(`${itemName(item)} ${worn ? 'equipped' : 'sent to your bag'}`)
    if (!j.cache?.length) onClose()
  }
  return (
    <div className="cache-layer" {...uiAttr('loot')}>
      <section ref={box} tabIndex={-1} className="cache-box" role="dialog" aria-modal="true" aria-label="War Cache">
        <header>
          <h2>War Cache · keep one</h2>
          <p>
            The other two become tidestones.{waiting > 0 && ` ${Math.ceil(waiting / 3)} more cache${waiting > 3 ? 's' : ''} waiting.`}
          </p>
          <Close onClick={onClose} label="Close War Cache" />
        </header>
        {refused && (
          <p className="cache-refused" role="alert">
            Cannot take it: {refused}. Make room, the cache will wait.
          </p>
        )}
        <div className="cache-cards">
          {cards.map((item, i) => {
            const need = BASE_BY_ID[item.baseId]?.reqLevel ?? 1
            return (
              <article key={item.uid} style={{ borderColor: RARITY_COLORS[item.rarity].border, '--rc': RARITY_COLORS[item.rarity].hex, '--i': i } as CSSProperties}>
                <ItemTooltipCard item={item} j={j} hints={[]} />
                <div className="cache-actions">
                  <button type="button" className="a-btn primary" disabled={j.level < need} onClick={() => claim(item, i, true)}>
                    {j.level < need ? `Needs level ${need}` : 'Equip now'}
                  </button>
                  <button type="button" className="a-btn" onClick={() => claim(item, i, false)}>
                    Keep in bag
                  </button>
                  <small>Others: +{rest(i)} tidestones</small>
                </div>
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}
