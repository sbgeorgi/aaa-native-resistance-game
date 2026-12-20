// Directional melee rules (0.12.0). Pure data and maths: no '@/' imports, so tools/combat-check.cjs can load it.
import { SPECIES } from './bestiary'
export type Zone = 'top' | 'left' | 'right' | 'low' | 'thrust'
export const ZONES: Zone[] = ['top', 'left', 'right', 'low', 'thrust']
// Mirror: an attacker's left cut meets the defender's right guard.
export const MIRROR: Record<Zone, Zone> = { top: 'top', left: 'right', right: 'left', low: 'low', thrust: 'thrust' }
export const ADJACENT: Record<Zone, Zone[]> = {
  top: ['left', 'right'],
  left: ['top', 'low'],
  right: ['top', 'low'],
  low: ['left', 'right'],
  thrust: ['top', 'left', 'right', 'low'],
}
// Keyboard fallback for aim. Not in catalog binds: binds are validated by journey.ts, so zone keys stay here.
export const ZONE_KEYS: Record<Zone, string> = { top: 'u', left: 'j', right: 'k', low: 'n', thrust: 'b' }

export const FLICK_PX = 22
export const FLICK_DECAY = 9
export const HALF_MULT = 0.6
export const HALF_STAMINA = 6
export const TAKEDOWN_MULT = 2.2
export const TAKEDOWN_RANGE = 2.6
export const WHIFF_WINDOW = 0.7
export const WHIFF_PUNISH = 0.3
export const FEINT_STAMINA = 5
export const CHAIN_WINDOW = 1.15


/** Guard coverage of an attack in `attack` by a guard in `guard`: 1 full, 0.5 or 0.35 partial, 0 none. */
export function coverage(attack: Zone, guard: Zone): number {
  if (attack === 'thrust' && guard !== 'thrust') return 0.35
  if (guard === MIRROR[attack]) return 1
  return ADJACENT[MIRROR[attack]].includes(guard) ? 0.5 : 0
}

// Light swing damage by zone (zip LIGHT table). A finisher's multiplier is its damage over this value.
export const LIGHT_DMG: Record<Zone, number> = { top: 15, left: 13, right: 13, low: 11, thrust: 16 }

export type Combo = {
  id: string
  name: string
  seq: Zone[]
  zone: Zone
  dmg: number
  reach: number // extra reach over the weapon's own reach: zip finisher reach minus the zip's 2.15 slash base, so it scales with the weapon
  knock: number
  arc: number
  un: boolean // ignores mob guard
  gb: boolean // guard break: big poise against a mob
  kd?: number // knockdown: stun seconds (zip hitstun) on a mob that survives the hit
}
// Ported from the zip's COMBOS table (moves.ts:128-164). Sequence = last up to 3 chain zones + current zone.
export const COMBOS: Combo[] = [
  { id: 'tidecutter', name: 'Tidecutter', seq: ['right', 'left', 'top'], zone: 'top', dmg: 38, reach: 0.25, knock: 5, arc: 1, un: true, gb: false },
  { id: 'reefhook', name: 'Reef Hook', seq: ['low', 'low', 'thrust'], zone: 'thrust', dmg: 36, reach: 0.75, knock: 6, arc: 0.5, un: true, gb: false },
  { id: 'ebbflow', name: 'Ebb & Flow', seq: ['left', 'right', 'left'], zone: 'left', dmg: 22, reach: 0.25, knock: 3, arc: 1, un: false, gb: true },
  { id: 'serpent', name: 'Serpent Coil', seq: ['thrust', 'low', 'top'], zone: 'low', dmg: 26, reach: 0.25, knock: 3, arc: 1.3, un: true, gb: false, kd: 1 },
  { id: 'suncrown', name: 'Sun Crown', seq: ['top', 'right', 'low', 'thrust'], zone: 'top', dmg: 52, reach: 0.25, knock: 7, arc: 1, un: true, gb: false, kd: 1.1 },
  { id: 'ironbreak', name: 'Iron Break', seq: ['top', 'top', 'low'], zone: 'low', dmg: 30, reach: 0.25, knock: 2.5, arc: 1, un: true, gb: true },
  { id: 'heronpierce', name: 'Heron Pierce', seq: ['right', 'thrust', 'thrust'], zone: 'thrust', dmg: 44, reach: 0.95, knock: 5, arc: 0.4, un: true, gb: false },
]

/** The named combo that `zone` completes after `prior` (the last strikes, oldest first), or null. */
export function matchCombo(prior: Zone[], zone: Zone): Combo | null {
  const seq = [...prior, zone]
  return COMBOS.find((c) => c.seq.length === seq.length && c.seq.every((z, i) => z === seq[i])) ?? null
}

/** Mob attack zone roll. `roll` is in [0, 1); Halberdiers favour the thrust. */
export function pickZone(name: string, roll: number): Zone {
  const w = name === 'Halberdier' ? [0.25, 0.15, 0.15, 0.15, 0.3] : (SPECIES[name]?.zones ?? [0.3, 0.2, 0.2, 0.3, 0])
  let r = roll
  for (let i = 0; i < ZONES.length; i++) {
    r -= w[i]
    if (r < 0) return ZONES[i]
  }
  return 'top'
}

// Mob brain: reaction delay (s), guard skill, feint chance per swing.
const BRAIN: Record<string, [number, number, number]> = {
  Officer: [0.2, 0.7, 0.32],
  Ironclad: [0.5, 0.55, 0.1],
  Corsair: [0.4, 0.5, 0.24],
}
export function brainOf(name: string, boss: boolean, story: boolean) {
  const [react, guard, feint] = BRAIN[name] ?? SPECIES[name]?.brain ?? [0.4, 0.3, 0.1]
  return { react, guard: (guard + (boss ? 0.15 : 0)) * (story ? 0.5 : 1), feint }
}
