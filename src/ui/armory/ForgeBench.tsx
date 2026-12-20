'use client'
// The Armory bench (0.19): sockets and gems, aspects and the codex, tempering, masterwork.
import type { ForgeJourney } from '@/game/items'

export type ForgeTab = 'sockets' | 'aspects' | 'temper' | 'masterwork' | 'gems'
// j is the live journey; onChange is called after every successful mutation so the host re-renders and saves.
export function ForgeBench({ j, uid, tab, onChange, onClose }: { j: ForgeJourney; uid?: string; tab?: ForgeTab; onChange: () => void; onClose: () => void }) {
  void j; void uid; void tab; void onChange
  return <button onClick={onClose}>Close</button>
}
