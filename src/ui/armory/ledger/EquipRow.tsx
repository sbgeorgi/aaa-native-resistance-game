'use client'
// One line of the equipment list: the slot's tile (the only focusable control, owned by the screen so click, double-click, drag and
// hover stay where they were) beside the item's name, level and power. The row takes the rarity edge and is a drop target.
import type { CSSProperties, DragEventHandler, ReactNode } from 'react'
import { RARITY_COLORS, itemPower, type ItemInstance, type Slot } from '@/game/items'
import { itemName } from '../ItemTooltipCard'

type Props = {
  slot: Slot
  slotLabel: string
  item?: ItemInstance
  tile: ReactNode
  on: boolean
  state: '' | 'fit' | 'nofit'
  onPick: () => void
  onDragOver: DragEventHandler<HTMLDivElement>
  onDrop: DragEventHandler<HTMLDivElement>
}

export function EquipRow({ slot, slotLabel, item, tile, on, state, onPick, onDragOver, onDrop }: Props) {
  const c = item ? RARITY_COLORS[item.rarity] : undefined
  return (
    <div
      className={'eq-row b-row' + (on ? ' on' : '') + (state ? ' ' + state : '')}
      data-slot={slot}
      style={c ? ({ '--rc': c.hex, '--rb': c.border, '--rbg': c.bg } as CSSProperties) : undefined}
      onClick={(e) => !(e.target as HTMLElement).closest('.eq-tile') && onPick()} // the tile handles its own click
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <span className="eq-tile">{tile}</span>
      <span className="eq-text">
        <span className="eq-slot b-eyebrow">{slotLabel}</span>
        {item ? <b className="eq-name" style={{ color: c?.hex }}>{itemName(item)}</b> : <em className="eq-empty">Empty</em>}
      </span>
      {item && (
        <span className="eq-nums b-num" aria-hidden>
          <span>iLvl {item.ilvl}</span>
          <b>{itemPower(item)}</b>
        </span>
      )}
    </div>
  )
}
