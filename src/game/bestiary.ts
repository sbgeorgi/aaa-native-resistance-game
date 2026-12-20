// 0.18 enemies: the one data seam every track reads (SPEC section 2-3 with SPEC-AMEND). Imports nothing: three-free and
// node-requireable, so combat, render, spawns and the checks all share these rows. catalog.ts spreads the stats into enemies.

export type KitPiece = 'Crossbow' | 'Arquebus' | 'Rodela' | 'Montante' | 'Drum' | 'Quiver' | 'Flask' | 'Leash' | 'Pavise'
export type Species = {
  stats: [number, number, number, number] // [hp, power, reach m, interval s] at AL 1
  elite?: true
  creature?: true // no guard, no weapon, never isRanged, drawn by CreatureActor
  model?: 'hog' | 'alano' | 'crocodile' | 'jaguar' // key in creatures.json
  scale?: number
  tint?: number
  tellY?: number
  leap?: number
  speed?: number
  wind?: number
  lunge?: number
  track?: number
  skid?: true
  circle?: true
  ambush?: number
  heavyEvery?: number
  zones?: [number, number, number, number, number] // [top, left, right, low, thrust]
  brain?: [number, number, number] // [react, guard, feint]
  aura?: { to: string; radius: number; rate: number } // to: a foe name or '*'
  kit?: { right?: KitPiece; left?: 'Rodela'; worn?: KitPiece[]; aim?: true; muzzle?: true }
  labOnly?: true // never in free-roam patrols (the jaguar is a mainland animal)
}
export type Dash = { dir: number; left: number; total: number; v: number }

const CREATURE_BRAIN: [number, number, number] = [0.3, 0, 0]
const HOG_ZONES: [number, number, number, number, number] = [0, 0.15, 0.15, 0.4, 0.3]

export const SPECIES: Record<string, Species> = {
  Ballestero: { stats: [65, 14, 16, 3.2], speed: 3.15, wind: 0.72, kit: { right: 'Crossbow', worn: ['Quiver', 'Pavise'], aim: true } },
  Espingardero: { stats: [60, 16, 20, 5.0], speed: 3.15, wind: 1.0, kit: { right: 'Arquebus', worn: ['Flask'], aim: true, muzzle: true } },
  Rodelero: { stats: [110, 12, 2.3, 1.75], speed: 3.15, wind: 0.52, brain: [0.2, 0.8, 0.15], kit: { left: 'Rodela' } },
  Montantero: { stats: [140, 21, 3.2, 3.0], elite: true, speed: 3.15, wind: 0.7, heavyEvery: 3, kit: { right: 'Montante' } },
  Perrero: { stats: [80, 11, 2.3, 1.9], speed: 3.15, wind: 0.52, aura: { to: 'Alano', radius: 30, rate: 1.25 }, kit: { worn: ['Leash'] } },
  Atambor: { stats: [55, 10, 2.1, 2.6], speed: 3.15, wind: 0.52, aura: { to: '*', radius: 20, rate: 1.12 }, kit: { worn: ['Drum'] } },
  Alano: {
    stats: [55, 11, 2.6, 1.7], creature: true, model: 'alano', tellY: 0.6, speed: 6.2, wind: 0.45,
    lunge: 11, track: 0.7, circle: true, zones: [0, 0.1, 0.1, 0.5, 0.3], brain: CREATURE_BRAIN,
  },
  'Feral hog': {
    stats: [95, 15, 6.5, 3.4], creature: true, model: 'hog', tellY: 0.7, speed: 4.6, wind: 0.9,
    lunge: 12, track: 0.2, skid: true, zones: HOG_ZONES, brain: CREATURE_BRAIN,
  },
  'Old Tusker': {
    stats: [135, 20, 7.0, 3.0], elite: true, creature: true, model: 'hog', scale: 1.15, tint: 0.78, tellY: 0.8, speed: 4.8, wind: 0.95,
    lunge: 12.5, track: 0.2, skid: true, heavyEvery: 2, zones: HOG_ZONES, brain: CREATURE_BRAIN,
  },
  'American crocodile': {
    stats: [145, 22, 3.0, 2.9], elite: true, creature: true, model: 'crocodile', tellY: 0.45, speed: 2.6, wind: 0.6,
    lunge: 9, track: 0.5, ambush: 6, zones: [0, 0.2, 0.2, 0.6, 0], brain: CREATURE_BRAIN,
  },
  Jaguar: {
    stats: [130, 20, 5.0, 3.1], elite: true, creature: true, model: 'jaguar', scale: 0.75, tellY: 0.75, speed: 5.2, wind: 0.85,
    lunge: 14, track: 0.8, leap: 0.85, circle: true, zones: [0.6, 0.15, 0.15, 0.1, 0], brain: [0.3, 0, 0.18], labOnly: true,
  },
}

export const SQUADS: Record<string, readonly string[]> = {
  'Dog pack': ['Perrero', 'Alano', 'Alano'],
  Sounder: ['Old Tusker', 'Feral hog', 'Feral hog'],
  Escuadra: ['Rodelero', 'Ballestero', 'Espingardero', 'Atambor'],
  'Escuadra mayor': ['Montantero', 'Rodelero', 'Ballestero', 'Espingardero', 'Atambor'],
}

export const BESTIARY_ELITES: string[] = Object.keys(SPECIES).filter((n) => SPECIES[n].elite)
export const isCreature = (name: string): boolean => !!SPECIES[name]?.creature
// 0..1 through a creature's committed dash, else -1
export const dash01 = (m: object): number => {
  const d = (m as { dash?: Dash }).dash
  return d && d.total > 0 ? Math.min(1, Math.max(0, 1 - d.left / d.total)) : -1
}
export const ringRadius = (name: string, heavy: boolean): number =>
  SPECIES[name]?.creature ? 1.14 * (SPECIES[name].scale ?? 1) : heavy ? 4.56 : 1.14
// Creature model ids behind foe or squad names, each once
export const modelsOf = (names: readonly string[]): string[] => [
  ...new Set(names.flatMap((n) => SQUADS[n] ?? [n]).flatMap((n) => (SPECIES[n]?.model ? [SPECIES[n].model] : []))),
]
// The renderer (engine.ts) replaces check; node checks keep the default
export const creatureGate: { check: (names: readonly string[]) => 'ready' | 'loading' | 'failed' } = { check: () => 'ready' }
