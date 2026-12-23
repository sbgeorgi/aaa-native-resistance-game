// 0.18 enemies: the one data seam every track reads (SPEC section 2-3 with SPEC-AMEND). Imports nothing: three-free and
// node-requireable, so combat, render, spawns and the checks all share these rows. catalog.ts spreads the stats into enemies.

export type KitPiece = 'Crossbow' | 'Arquebus' | 'Rodela' | 'Montante' | 'Drum' | 'Quiver' | 'Flask' | 'Leash' | 'Pavise'
export type Species = {
  stats: [number, number, number, number] // [hp, power, reach m, interval s] at AL 1
  elite?: true
  boss?: true // ranked as a boss (loot, stagger, bands) though it is met in the open
  creature?: true // no guard, no weapon, never isRanged, drawn by CreatureActor
  model?: 'hog' | 'alano' | 'crocodile' | 'jaguar' | 'barracuda' | 'moray' | 'shark' | 'octopus' | 'oldtooth' // key in creatures.json
  scale?: number
  tint?: number
  stand?: number // m from the hero it keeps at the least: about half its own length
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
  // 0.26
  swarm?: true // fodder: comes in fives to eights, dies in a hit or two and pays little
  sidle?: true // weaves from side to side as it closes in
  lurks?: true // lies still and unmarked until you are nearly on it
  holds?: number // seconds its lunge pins you; a dodge breaks free
  armour?: number // share of a plain strike that gets through its front
  slam?: true // no lunge: a slow ring slam, jumped or walked out of
  swim?: number // lives under water and changes depth at this many metres a second (deep.ts); never on land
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
    stats: [95, 15, 6.5, 3.4], creature: true, model: 'hog', tint: 5, tellY: 0.7, speed: 4.6, wind: 0.9,
    lunge: 12, track: 0.2, skid: true, zones: HOG_ZONES, brain: CREATURE_BRAIN,
  },
  'Old Tusker': {
    stats: [135, 20, 7.0, 3.0], elite: true, creature: true, model: 'hog', scale: 1.15, tint: 3.9, tellY: 0.8, speed: 4.8, wind: 0.95,
    lunge: 12.5, track: 0.2, skid: true, heavyEvery: 2, zones: HOG_ZONES, brain: CREATURE_BRAIN,
  },
  'American crocodile': {
    stats: [145, 22, 3.0, 2.9], elite: true, creature: true, model: 'crocodile', tellY: 0.45, speed: 2.6, wind: 0.6,
    lunge: 9, track: 0.5, ambush: 6, zones: [0, 0.2, 0.2, 0.6, 0], brain: CREATURE_BRAIN,
  },
  Jaguar: {
    stats: [130, 20, 5.0, 3.1], elite: true, creature: true, model: 'jaguar', scale: 0.75, stand: 1.35, tellY: 0.75, speed: 5.2, wind: 0.85,
    lunge: 14, track: 0.8, leap: 0.85, circle: true, zones: [0.6, 0.15, 0.15, 0.1, 0], brain: [0.3, 0, 0.18], labOnly: true,
  },
  // 0.26: no `model`, their bodies are built in code (critters.ts), so creatureGate never waits for them
  'Land crab': {
    stats: [56, 10, 2.2, 2.3], creature: true, swarm: true, sidle: true, tellY: 0.35, speed: 3.9, wind: 0.5,
    lunge: 7, track: 0.4, zones: [0, 0.1, 0.1, 0.8, 0], brain: CREATURE_BRAIN,
  },
  'Cave bat': {
    stats: [48, 9, 2.6, 1.8], creature: true, swarm: true, circle: true, tellY: 1.5, speed: 6.4, wind: 0.36,
    lunge: 11, track: 0.7, leap: 0.35, zones: [0.7, 0.15, 0.15, 0, 0], brain: CREATURE_BRAIN,
  },
  Boa: {
    stats: [105, 14, 4.4, 4.2], creature: true, lurks: true, tellY: 0.45, speed: 2.5, wind: 0.6,
    lunge: 12, track: 0.4, holds: 1.2, zones: [0, 0.15, 0.15, 0.5, 0.2], brain: CREATURE_BRAIN,
  },
  'Giant crab': {
    stats: [82, 19, 3.4, 3.6], elite: true, creature: true, tellY: 1.3, speed: 2.3, wind: 1.15,
    armour: 0.45, slam: true, zones: [1, 0, 0, 0, 0], brain: CREATURE_BRAIN,
  },
  // The sea floor. Three numbers moved off the design (38 hp, 14 and 30 power) into the bands progression-check holds. Until a model is in creatures.json the gate answers 'failed' and deep.ts leaves the place unguarded
  Picúa: {
    stats: [48, 9, 3.6, 2.4], creature: true, model: 'barracuda', labOnly: true, swim: 3.5, tellY: 0.4, speed: 5.4, wind: 0.6,
    lunge: 13, track: 0.3, circle: true, zones: [0, 0.3, 0.3, 0.2, 0.2], brain: CREATURE_BRAIN,
  },
  Morena: {
    stats: [70, 16, 4, 2.8], creature: true, model: 'moray', labOnly: true, swim: 1.5, tellY: 0.4, speed: 0, wind: 0.7,
    lunge: 12, track: 0.4, zones: [0, 0.2, 0.2, 0.4, 0.2], brain: CREATURE_BRAIN,
  },
  Tiburón: {
    stats: [150, 22, 7, 5], elite: true, creature: true, model: 'shark', labOnly: true, swim: 2.2, tellY: 0.7, speed: 5, wind: 0.9,
    lunge: 14, track: 0.3, skid: true, circle: true, zones: [0.1, 0.25, 0.25, 0.4, 0], brain: CREATURE_BRAIN,
  },
  Pulpo: {
    stats: [120, 16, 3.4, 3.2], elite: true, creature: true, model: 'octopus', labOnly: true, swim: 0.8, tellY: 0.9, speed: 1.8, wind: 0.8,
    slam: true, zones: [1, 0, 0, 0, 0], brain: CREATURE_BRAIN,
  },
  'The Old Tooth': {
    stats: [1150, 22, 11, 4.2], boss: true, creature: true, model: 'oldtooth', labOnly: true, swim: 3, tellY: 1.2, speed: 6, wind: 1.1,
    lunge: 16, track: 0.25, skid: true, circle: true, zones: [0.1, 0.25, 0.25, 0.4, 0], brain: CREATURE_BRAIN,
  },
}

export const SQUADS: Record<string, readonly string[]> = {
  'Dog pack': ['Perrero', 'Alano', 'Alano'],
  Sounder: ['Old Tusker', 'Feral hog', 'Feral hog'],
  Escuadra: ['Rodelero', 'Ballestero', 'Espingardero', 'Atambor'],
  'Escuadra mayor': ['Montantero', 'Rodelero', 'Ballestero', 'Espingardero', 'Atambor'],
  'Barracuda pair': ['Picúa', 'Picúa'],
  'Barracuda run': ['Picúa', 'Picúa', 'Picúa'],
  'Moray den': ['Morena'],
  'Wreck watch': ['Tiburón', 'Picúa'],
  'Hoard keepers': ['Pulpo', 'Morena'],
}

export const BESTIARY_ELITES: string[] = Object.keys(SPECIES).filter((n) => SPECIES[n].elite)
export const isCreature = (name: string): boolean => !!SPECIES[name]?.creature
// 0..1 through a creature's committed dash, else -1
export const dash01 = (m: object): number => {
  const d = (m as { dash?: Dash }).dash
  return d && d.total > 0 ? Math.min(1, Math.max(0, 1 - d.left / d.total)) : -1
}
export const ringRadius = (name: string, heavy: boolean): number =>
  SPECIES[name]?.creature && !SPECIES[name].slam ? 1.14 * (SPECIES[name].scale ?? 1) : heavy ? 4.56 : 1.14
// Creature model ids behind foe or squad names, each once
export const modelsOf = (names: readonly string[]): string[] => [
  ...new Set(names.flatMap((n) => SQUADS[n] ?? [n]).flatMap((n) => (SPECIES[n]?.model ? [SPECIES[n].model] : []))),
]
// The renderer (engine.ts) replaces check; node checks keep the default
export const creatureGate: { check: (names: readonly string[]) => 'ready' | 'loading' | 'failed' } = { check: () => 'ready' }
