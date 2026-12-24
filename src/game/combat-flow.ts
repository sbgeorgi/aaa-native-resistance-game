import { MIRROR, type Zone } from './zones'

export const FLOW = {
  lightStart: .085, heavyStart: .18, counterStart: .065, inputBuffer: .25,
  charge: .38, guardTap: .115, guardReset: .13, guardFresh: .5, guardBreak: .62,
  lightRecovery: .31, heavyRecovery: .56, focusRange: 21,
} as const

export type TellKind = 'guard' | 'dodge' | 'projectile' | 'exposed' | 'staggered'
export type CombatTell = { kind: TellKind; left: number; total: number; zone?: Zone; release?: boolean }

export function tellZone(zone: Zone): Zone { return MIRROR[zone] }

// The foe's hit envelope, shared by the hit check and the chart
export function strikeWidth(heavy: boolean, ranged: boolean, distance: number) {
  return heavy ? Math.PI : ranged ? Math.max(.108, 2.4 / Math.max(1, distance)) : 1.51
}

export function strikeRange(range: number, heavy: boolean, ranged: boolean) {
  return heavy ? 4.6 : ranged ? Math.max(12, range) + 1 : range + .45
}
