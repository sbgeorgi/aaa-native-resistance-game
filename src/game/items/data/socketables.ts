// 0.19 socketables: gems (7 kinds x 5 grades) and glyphs (rites and invocations).
import type { GemDef, InvocationDef, RiteDef, Slot, SocketKind } from '../types'

// Most sockets an item of this slot can have (BaseDef.maxSockets overrides).
export const SOCKET_MAX: Readonly<Record<Slot, number>> = {
  weapon: 2, offhand: 1, helm: 2, chest: 2, gloves: 0, legs: 2, boots: 0, amulet: 1, ring1: 1, ring2: 1,
}
export const socketKind = (slot: Slot): SocketKind =>
  slot === 'weapon' || slot === 'offhand' ? 'weapon' : slot === 'amulet' || slot === 'ring1' || slot === 'ring2' ? 'jewelry' : 'armor'

export const GEMS: readonly GemDef[] = []
export const RITES: readonly RiteDef[] = []
export const INVOCATIONS: readonly InvocationDef[] = []
