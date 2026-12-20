'use client'
// "Stats & Materials" sheet (0.19): every stat with its sources, attribute allocation and respec, the material counts.
import type { ForgeJourney } from '@/game/items'

export function StatSheet({ j, onChange, onClose }: { j: ForgeJourney & { weapon: number }; onChange: () => void; onClose: () => void }) {
  void j; void onChange
  return <button onClick={onClose}>Close</button>
}
