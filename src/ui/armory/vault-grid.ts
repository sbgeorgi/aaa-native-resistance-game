// Pure helpers of the Mockup A inventory and stash (no React, no CSS: tools/vault-check.cjs runs them under plain node).
// Footprints are display only: the bag is still a list of at most STASH_MAX pieces; the grid packs them with `grid-auto-flow: dense`.

export type Footprint = { w: number; h: number }

// Columns x rows of a piece's well in the backpack grid (MOCKUP_A: weapons 1x3, chest 2x3, helm 2x2, rings 1x1). Unknown slots stay 1x1.
const SLOT_FOOTPRINT: Readonly<Record<string, Footprint>> = {
  weapon: { w: 1, h: 3 },
  offhand: { w: 2, h: 2 },
  helm: { w: 2, h: 2 },
  chest: { w: 2, h: 3 },
  gloves: { w: 2, h: 2 },
  legs: { w: 2, h: 3 },
  boots: { w: 2, h: 2 },
  amulet: { w: 1, h: 1 },
  ring1: { w: 1, h: 1 },
  ring2: { w: 1, h: 1 },
}
// Two families differ from their slot: a flint dagger is not a spear, a totem is not a shield. (BASE_FAMILIES ids; no base carries a two-hand flag.)
const FAMILY_FOOTPRINT: Readonly<Record<string, Footprint>> = { w_pedernal: { w: 1, h: 2 }, off_totem: { w: 1, h: 2 } }
const UNIT: Footprint = { w: 1, h: 1 }

export const footprint = (slot: string, family?: string): Footprint => (family && FAMILY_FOOTPRINT[family]) || SLOT_FOOTPRINT[slot] || UNIT
export const cells = (f: Footprint): number => f.w * f.h

// How many empty wells to draw after the pieces: whole rows of `cols`, at least `minRows`, with one spare row so the packer always has room.
export function emptyCells(used: number, cols: number, minRows: number): number {
  const rows = Math.max(minRows, Math.ceil(used / cols) + 1)
  return rows * cols - used
}

// Highlight search: every whitespace-separated word must appear in the haystack (case-insensitive). An empty query matches nothing special.
export const matchQuery = (haystack: string, query: string): boolean => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hay = haystack.toLowerCase()
  return words.every((w) => hay.includes(w))
}

// The village vault is one list of at most `max` pieces shown as `tabs` named tabs of `max / tabs` slots each.
export const VAULT_TABS = ['Harbor', 'Reef', 'Canopy', 'Summit'] as const
export const tabCap = (max: number): number => Math.ceil(max / VAULT_TABS.length)
export const tabSlice = <T>(list: readonly T[], tab: number, max: number): T[] => list.slice(tab * tabCap(max), (tab + 1) * tabCap(max))
