'use client'
// The 3D hero wearing the equipped gear, in the middle of the character screen (0.19).
import type { ItemInstance, Slot } from '@/game/items'

export function HeroDoll({ equipped, weapon, className }: { equipped: Partial<Record<Slot, ItemInstance>>; weapon: number; className?: string }) {
  return <div className={className} data-slots={Object.keys(equipped).length} data-weapon={weapon} />
}
