// HUD loot: ground tags (hold Alt for every drop), the aggregated pickup toast, the War Cache and loot-filter cards, one-time loot tips
import { useEffect, useState, type CSSProperties } from 'react'
import type { Engine, Frame } from '@/game/engine'
import type { Journey } from '@/game/journey'
import { rarityLabel, RARITIES_ORDER, RARITY_COLORS, type ItemInstance } from '@/game/items'
import type { LootFilter } from '@/game/items/types'
import { ItemIcon } from './armory/ItemIcon'
import { itemName } from './armory/ItemTooltipCard'
import './loot-b.css'

const tint = (it: ItemInstance) => ({ '--rc': RARITY_COLORS[it.rarity].hex }) as CSSProperties

export const setLootFilter = (j: Journey, filter: LootFilter) => {
  j.lootFilter = filter
}

// Tags that would overlap stack upwards. x and y are fractions of a w x h view, w on a tag is its own width in px (else tagW);
// returns how far to lift each tag, in px
export function stackTags(tags: { x: number; y: number; w?: number }[], w: number, h: number, tagW: number, tagH: number) {
  const placed: { x: number; y: number; w: number }[] = [],
    lift = tags.map(() => 0)
  tags
    .map((t, k) => ({ t, k }))
    .sort((a, b) => b.t.y - a.t.y)
    .forEach(({ t, k }) => {
      const x = t.x * w,
        own = t.w ?? tagW
      let y = t.y * h
      while (placed.some((p) => Math.abs(p.x - x) < (p.w + own) / 2 && Math.abs(p.y - y) < tagH)) {
        y -= tagH
        lift[k] += tagH
      }
      placed.push({ x, y, w: own })
    })
  return lift
}

// The two loot lessons, shown once through the HUD's tip line (settings.tips remembers them)
export function lootTip(j: Journey, busy: boolean, key: string) {
  if (busy) return null
  const seen = j.settings.tips ?? []
  const tips: [string, boolean, string][] = [
    ['loot_bench', !!j.firstRun?.includes('fr_orb') && (j.inventory.orb_transmute ?? 0) > 0, `Tideglass Etching found · press ${key} to open your pack and use it`],
    ['loot_salvage', j.stash.length >= 8, `Your pack is filling · press ${key} to open it and salvage spare gear`],
  ]
  const t = tips.find(([id, on]) => on && !seen.includes(id))
  return t ? { id: t[0], text: t[2] } : null
}

export function LootHud({ engine, frame }: { engine: Engine; frame: Frame }) {
  const s = engine.sim,
    j = s.j
  const [alt, setAlt] = useState(false),
    [peek, setPeek] = useState(false) // the touch stand-in for holding Alt
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return
      e.preventDefault() // a released Alt would focus the browser menu
      setAlt(e.type === 'keydown')
    }
    const off = () => setAlt(false)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('blur', off)
    }
  }, [])
  const all = frame.tags ?? [],
    hidden = all.filter((t) => !t.shown).length,
    tags = all.filter((t) => t.shown || alt || peek),
    coarse = tags.length > 0 && window.matchMedia('(pointer: coarse)').matches,
    // a tag slides from left- to right-aligned on its anchor as it nears the edges, so no label leaves the screen
    slide = (x: number) => Math.min(1, Math.max(0, x)),
    big = tags.length > 0 && window.innerWidth >= 1400, // loot-b.css draws larger tags from here up
    boxes = tags.map((t) => {
      const w = Math.min(big ? 440 : 270, itemName(t.item).length * (big ? 9.6 : 8.4) + 20) // the pill, estimated from its name
      return { w, x: t.x + ((0.5 - slide(t.x)) * w) / window.innerWidth, y: t.y }
    }),
    lift = tags.length ? stackTags(boxes, window.innerWidth, window.innerHeight, 170, coarse ? 48 : big ? 36 : 30) : []
  const quiet = !s.inBattle && !s.paused && !s.dying
  const batch = s.loot.time > 0 ? s.loot.items : [],
    best = batch.reduce<ItemInstance | undefined>((a, b) => (!a || RARITIES_ORDER.indexOf(b.rarity) > RARITIES_ORDER.indexOf(a.rarity) ? b : a), undefined)
  const pick = (filter: LootFilter) => {
    setLootFilter(j, filter)
    s.persist()
  }
  return (
    <>
      {tags.map((t, k) => {
        const style = { ...tint(t.item), left: t.x * 100 + '%', top: t.y * 100 + '%', marginTop: -lift[k], translate: `${-100 * slide(t.x)}% -100%` }
        const label = `${itemName(t.item)} · ${rarityLabel(t.item)}`
        return t.near && quiet ? (
          <button
            key={t.item.uid}
            type="button"
            className="loot-tag"
            style={style}
            aria-label={`Pick up ${label}`}
            onClick={() => {
              const g = s.groundItems.find((x) => x.item === t.item)
              if (g) s.take(g)
            }}
          >
            {itemName(t.item)}
          </button>
        ) : (
          <span key={t.item.uid} className={'loot-tag' + (t.shown ? '' : ' filtered')} style={style} aria-label={label}>
            {itemName(t.item)}
          </span>
        )
      })}
      <div className="loot-side">
        {quiet && !!j.cache?.length && (
          <button type="button" className="loot-cache" onClick={() => engine.pause('inventory')}>
            <strong>War Cache waiting</strong>
            <span>Choose a card · {s.key('inventory')}</span>
          </button>
        )}
        {quiet && !j.cache?.length && j.level >= 8 && j.lootFilter === undefined && (
          <div className="loot-offer" role="group" aria-label="Loot filter">
            <strong>Smart loot filter</strong>
            <span>Tags rare and better, and magic only when it is an upgrade. Nothing is destroyed; hold Alt to see every drop.</span>
            <button type="button" onClick={() => pick('smart')}>
              Use Smart
            </button>
            <button type="button" onClick={() => pick('all')}>
              Keep All
            </button>
          </div>
        )}
        {hidden > 0 && !s.inBattle && (
          <button type="button" className="loot-hidden" aria-pressed={peek} onClick={() => setPeek(!peek)}>
            {hidden} filtered · hold Alt
          </button>
        )}
        {best && (
          <div className="loot-toast" key={s.loot.id} style={tint(best)} role="status" aria-live="polite">
            <ItemIcon item={best} size={40} />
            <strong>{itemName(best)}</strong>
            <span>
              Picked up · {rarityLabel(best)}
              {batch.length > 1 ? ` · +${batch.length - 1} more` : ''}
            </span>
          </div>
        )}
      </div>
    </>
  )
}
