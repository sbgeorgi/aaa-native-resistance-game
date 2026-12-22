'use client'
// Compare card (Mockup A): the worn item and the hovered one side by side at equal width, rows aligned by affix family, a power pill with a labelled
// delta on top and one footer hint line. It composes two ItemTooltipCards (one card anatomy), so every row, tier badge and roll meter reads the same.
// At 560 px and under it is a tabbed sheet (Item | Equipped | Tiers) with the delta strip pinned on top. The hover host (CharacterScreen's Floating)
// mounts it in place of ItemTooltipCard for an item that is not worn and has a worn counterpart; anything else falls back to the single card.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { UNIQUE_BY_ID, compareItemWithEquipped, itemPower, statText, targetSlot, type ItemInstance, type JourneyLike, type Slot } from '@/game/items'
import { HintBar } from '../Ornaments'
import { uiAttr } from '../direction'
import { ItemTooltipCard, useAltHeld, type CardAlign } from './ItemTooltipCard'
import './compare.css'

const TICK_MS = 240

// A number that counts up to `to` over 240 ms (0 ms under reduced motion). The first paint already shows the final value.
function Tick({ to, signed = false }: { to: number; signed?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const fmt = (v: number) => (signed && v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v))
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t0 = performance.now()
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / TICK_MS)
      el.textContent = fmt(to * (1 - (1 - k) ** 3))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    el.textContent = fmt(0)
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      el.textContent = fmt(to)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fmt only closes over `signed`, which never changes for one mount
  }, [to])
  return <span ref={ref}>{fmt(to)}</span>
}

export function CompareCard({
  item,
  j,
  slot,
  hints = [['Alt', 'Tiers']],
}: {
  item: ItemInstance
  j: Pick<JourneyLike, 'equipped' | 'level'>
  slot?: Slot // the slot being compared against (ring2), default: the slot the item would take
  hints?: readonly (readonly [key: ReactNode, label: string])[] // footer hints: pass Shift Pin and E Equip once the host binds them
}) {
  const held = useAltHeld(),
    [tiers, setTiers] = useState(false),
    [tab, setTab] = useState<'item' | 'equipped'>('item')
  const target = slot ?? targetSlot(j.equipped, item),
    worn = j.equipped[target]
  if (!worn || worn.uid === item.uid) return <ItemTooltipCard item={item} j={j} equipped={!!worn} slot={slot} />

  const alt = held || tiers,
    mine = itemPower(item),
    theirs = itemPower(worn),
    dPower = mine - theirs,
    pct = theirs > 0 ? Math.round((100 * dPower) / theirs) : 0,
    tone = dPower > 0 ? 'up' : dPower < 0 ? 'down' : '',
    deltas = compareItemWithEquipped(j, item, target),
    fam = (it: ItemInstance) => it.affixes.map((a) => a.family),
    a = fam(worn),
    b = fam(item),
    align: CardAlign = {
      fams: b.filter((f) => a.includes(f)), // shared families line up first; each card then lists its own, without ghost gaps
      fixed: Math.max(...[worn, item].map((it) => (it.uniqueId ? (UNIQUE_BY_ID[it.uniqueId]?.mods.length ?? 0) : 0))),
      tempers: Math.max(worn.tempers?.length ?? 0, item.tempers?.length ?? 0),
    }
  return (
    <div className="cmp" {...uiAttr('compare')} data-tab={tab}>
      <div className="cmp-strip a-frame raised">
        <span key={dPower} className={'a-pill pulse ' + tone}>
          <Tick to={dPower} signed /> Item power
        </span>
        <span className={'cmp-verdict ' + tone}>
          <span className="a-eyebrow">{dPower > 0 ? 'Upgrade' : dPower < 0 ? 'Downgrade' : 'Same power'}</span>
          {dPower !== 0 && (
            <b>
              <Tick to={pct} signed />%
            </b>
          )}
          <span className="cmp-bar" style={{ '--w': `${Math.min(100, Math.abs(pct))}%` } as CSSProperties} aria-hidden>
            <i />
          </span>
        </span>
        <div className="cmp-deltas">
          {(
            [
              ['up', 'Gains', deltas.filter((d) => d.delta > 0)],
              ['down', 'Losses', deltas.filter((d) => d.delta <= 0)],
            ] as const
          ).map(([side, label, list]) => (
            <ul key={side} className={side} aria-label={label}>
              <li className="a-eyebrow" aria-hidden>
                {label}
              </li>
              {list.map((d) => {
                const text = statText(d.stat, d.delta),
                  cut = text.indexOf(' ')
                return (
                  <li key={d.stat}>
                    <b>{text.slice(0, cut)}</b> <span>{text.slice(cut + 1)}</span>
                  </li>
                )
              })}
              {!list.length && <li className="more">None</li>}
            </ul>
          ))}
        </div>
      </div>
      <div className="cmp-tabs" role="tablist" aria-label="Compare">
        {(['item', 'equipped'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'item' ? 'Item' : 'Equipped'}
          </button>
        ))}
        <button type="button" aria-pressed={tiers} className={tiers ? 'on' : ''} onClick={() => setTiers((v) => !v)}>
          Tiers
        </button>
      </div>
      <div className="cmp-pair">
        <ItemTooltipCard item={worn} j={j} slot={target} role="equipped" vs={item} align={align} alt={alt} />
        <ItemTooltipCard item={item} j={j} slot={target} role="candidate" vs={worn} align={align} alt={alt} />
      </div>
      {hints.length > 0 && <HintBar hints={hints} />}
    </div>
  )
}
