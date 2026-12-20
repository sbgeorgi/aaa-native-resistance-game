// 0.19 aspects: the power of a legendary item. Stored in the codex when extracted, imprinted onto a rare.
import type { AspectCategory, AspectDef, Slot } from '../types'

export const ASPECT_SLOTS: Readonly<Record<AspectCategory, readonly Slot[]>> = {
  offensive: ['weapon', 'gloves', 'ring1', 'ring2', 'amulet'],
  defensive: ['helm', 'chest', 'legs', 'offhand', 'amulet'],
  resource: ['ring1', 'ring2', 'amulet'],
  mobility: ['boots', 'amulet'],
  utility: ['helm', 'chest', 'gloves', 'boots', 'offhand', 'amulet'],
}
export const ASPECTS: readonly AspectDef[] = []
