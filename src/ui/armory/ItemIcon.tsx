'use client'
// Item art for a square tile (0.19). ItemIcon draws a gear item; StackIcon draws a stackable (gem, glyph, material, supply).
import type { ItemInstance } from '@/game/items'

export function ItemIcon({ item, size = 56 }: { item: ItemInstance; size?: number }) {
  return <span style={{ width: size, height: size, display: 'inline-block' }} data-base={item.baseId} />
}
export function StackIcon({ id, size = 56 }: { id: string; size?: number }) {
  return <span style={{ width: size, height: size, display: 'inline-block' }} data-id={id} />
}
