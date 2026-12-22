'use client'
// The War Cache reveal (ITEMIZATION_SPEC 7): the first three cards of j.cache, one to keep. Mounted by the bag (Pack.tsx)
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { BASE_BY_ID, claimCache, RARITY_COLORS, SALVAGE_TIDESTONES, type ItemInstance } from '@/game/items'
import { equipGear, type Journey } from '@/game/journey'
import { Close } from '../Ornaments'
import { useModalFocus } from '../useModalFocus'
import { ItemTooltipCard, itemName } from './ItemTooltipCard'
import './loot.css'

export function WarCache({ j, done, onClose }: { j: Journey; done: (msg?: string) => void; onClose: () => void }) {
  const box = useRef<HTMLElement>(null),
    [refused, setRefused] = useState('')
  useModalFocus(box)
  // Escape closes the cache alone, not the bag under it
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])
  const cards = (j.cache ?? []).slice(0, 3),
    waiting = Math.ceil(((j.cache?.length ?? 0) - cards.length) / 3)
  if (!cards.length) return null
  // every card not picked turns into tidestones
  const rest = (i: number) => cards.reduce((n, c, k) => (k === i ? n : n + SALVAGE_TIDESTONES[c.rarity]), 0)
  const claim = (item: ItemInstance, i: number, equip: boolean) => {
    const r = claimCache(j, i)
    if (!r.ok) return setRefused(r.reason)
    setRefused('')
    const worn = equip && equipGear(j, item).ok
    done(`${itemName(item)} ${worn ? 'equipped' : 'sent to your bag'}`)
    if (!j.cache?.length) onClose()
  }
  return (
    <div className="cache-layer">
      <section ref={box} tabIndex={-1} className="cache-box" role="dialog" aria-modal="true" aria-label="War Cache">
        <header>
          <h2>War Cache · keep one</h2>
          <p>
            The others become tidestones.{waiting > 0 && ` ${waiting} more cache${waiting > 1 ? 's' : ''} waiting.`}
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
              <article key={item.uid} style={{ '--rc': RARITY_COLORS[item.rarity].hex, '--i': i } as CSSProperties}>
                <ItemTooltipCard item={item} j={j} />
                <div className="cache-actions">
                  <button type="button" className="chr-btn pri" disabled={j.level < need} onClick={() => claim(item, i, true)}>
                    {j.level < need ? `Needs level ${need}` : 'Equip now'}
                  </button>
                  <button type="button" className="chr-btn" onClick={() => claim(item, i, false)}>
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
