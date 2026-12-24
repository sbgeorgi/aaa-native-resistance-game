// The fish of the isles: twelve Caribbean species with the depth, hour and temper of the real ones. Weights in kg.
export type Habitat = 'flat' | 'reef' | 'open'
export type Bait = 'shrimp' | 'crab' | 'sardine' | 'feather'
export const BAITS: Record<Bait, string> = { shrimp: 'live shrimp', crab: 'crab', sardine: 'sardine', feather: 'feather lure' }
export type Fish = {
  id: string; name: string; taino: string; latin: string
  kg: [least: number, usual: number, most: number]
  /** Length in metres at the usual weight; it grows with the cube root of the weight */
  long: number
  depth: [number, number]
  where: Habitat[]
  hours: 'any' | 'day' | 'dusk' | 'night'
  bait: Bait[]
  /** Holds along the drop-off */
  ledge?: boolean
  rarity: 0 | 1 | 2 | 3
  /** 0..1: how hard it pulls for its weight, how long it lasts, how it fights */
  pull: number; stamina: number; run: number; dive: number; leap: number
  note: string
}
export const FISHES: Fish[] = [
  { id: 'yellowtail', name: 'Yellowtail snapper', taino: 'Colirrubia', latin: 'Ocyurus chrysurus', kg: [0.3, 0.9, 3.8], long: 0.4, depth: [2, 14], where: ['reef', 'open'], hours: 'night', bait: ['shrimp'], ledge: true, rarity: 0, pull: 0.42, stamina: 0.4, run: 0.5, dive: 0.2, leap: 0, note: 'Schools above the reef. Light in the mouth: keep the line soft.' },
  { id: 'bonefish', name: 'Bonefish', taino: 'Macabí', latin: 'Albula vulpes', kg: [0.6, 1.9, 6.2], long: 0.5, depth: [1, 4.5], where: ['flat'], hours: 'day', bait: ['shrimp', 'crab'], rarity: 0, pull: 0.72, stamina: 0.55, run: 1, dive: 0, leap: 0, note: 'The ghost of the flats. Its first run is the fastest thing in the shallows.' },
  { id: 'mutton', name: 'Mutton snapper', taino: 'Pargo', latin: 'Lutjanus analis', kg: [1.2, 3.6, 13], long: 0.6, depth: [3, 14], where: ['reef'], hours: 'any', bait: ['sardine', 'crab'], ledge: true, rarity: 0, pull: 0.6, stamina: 0.6, run: 0.45, dive: 0.6, leap: 0, note: 'Runs for the coral. Turn its head before it gets there.' },
  { id: 'trigger', name: 'Queen triggerfish', taino: 'Cachúa', latin: 'Balistes vetula', kg: [0.8, 2.2, 5.4], long: 0.42, depth: [3, 14], where: ['reef'], hours: 'day', bait: ['crab'], rarity: 1, pull: 0.66, stamina: 0.65, run: 0.35, dive: 0.75, leap: 0, note: 'Turns its flat side to you and dares you to pull.' },
  { id: 'snook', name: 'Common snook', taino: 'Róbalo', latin: 'Centropomus undecimalis', kg: [1.5, 4.2, 18], long: 0.72, depth: [1, 6], where: ['flat', 'reef'], hours: 'dusk', bait: ['sardine', 'shrimp'], rarity: 1, pull: 0.7, stamina: 0.6, run: 0.75, dive: 0.2, leap: 0.45, note: 'Hunts the edge of the light. Shakes its gill plates to cut the line.' },
  { id: 'grouper', name: 'Nassau grouper', taino: 'Cherna', latin: 'Epinephelus striatus', kg: [2, 6.5, 25], long: 0.68, depth: [5, 26], where: ['reef'], hours: 'any', bait: ['sardine', 'crab'], ledge: true, rarity: 1, pull: 0.85, stamina: 0.55, run: 0.15, dive: 1, leap: 0, note: 'One brutal dive for its cave. Hold it for ten breaths and it is yours.' },
  { id: 'permit', name: 'Permit', taino: 'Palometa', latin: 'Trachinotus falcatus', kg: [3, 8, 27], long: 0.74, depth: [1, 8], where: ['flat', 'reef'], hours: 'day', bait: ['crab'], rarity: 2, pull: 0.88, stamina: 0.9, run: 0.85, dive: 0.2, leap: 0, note: 'Wary, deep-sided, tireless. A lifetime’s fish on a hand line.' },
  { id: 'barracuda', name: 'Great barracuda', taino: 'Picúa', latin: 'Sphyraena barracuda', kg: [2.5, 8, 46], long: 1.05, depth: [2, 20], where: ['reef', 'open'], hours: 'any', bait: ['sardine', 'feather'], ledge: true, rarity: 1, pull: 0.8, stamina: 0.5, run: 1, dive: 0.1, leap: 0.55, note: 'All speed, little staying power. Mind the teeth at the gunwale.' },
  { id: 'mahi', name: 'Mahi-mahi', taino: 'Dorado', latin: 'Coryphaena hippurus', kg: [3, 9, 39], long: 1, depth: [8, 60], where: ['open'], hours: 'day', bait: ['feather', 'sardine'], rarity: 1, pull: 0.82, stamina: 0.7, run: 0.8, dive: 0.1, leap: 0.9, note: 'Burns gold when hooked and spends half the fight in the air.' },
  { id: 'wahoo', name: 'Wahoo', taino: 'Peto', latin: 'Acanthocybium solandri', kg: [6, 16, 80], long: 1.4, depth: [10, 60], where: ['open'], hours: 'any', bait: ['feather'], ledge: true, rarity: 2, pull: 0.95, stamina: 0.7, run: 1, dive: 0.35, leap: 0.15, note: 'The fastest run in the sea. Give it line, or lose it.' },
  { id: 'tarpon', name: 'Tarpon', taino: 'Sábalo', latin: 'Megalops atlanticus', kg: [12, 34, 130], long: 1.6, depth: [2, 12], where: ['flat', 'reef'], hours: 'dusk', bait: ['sardine', 'crab'], rarity: 2, pull: 0.92, stamina: 1, run: 0.7, dive: 0.2, leap: 1, note: 'The silver king. When it leaps, bow: a tight line throws the hook.' },
  { id: 'marlin', name: 'Blue marlin', taino: 'Aguja azul', latin: 'Makaira nigricans', kg: [60, 140, 636], long: 2.9, depth: [12, 90], where: ['open'], hours: 'day', bait: ['feather', 'sardine'], ledge: true, rarity: 3, pull: 1, stamina: 1, run: 1, dive: 0.5, leap: 0.95, note: 'It fights the boat, not the line. Bring strong cord and a long afternoon.' },
]
export const fishById = (id: string) => FISHES.find((f) => f.id === id)
/** The kinds a shoal over this ground shows at this hour: what is seen leaping is what is down there. Nothing giant */
export function schooling(where: Habitat | 'ledge', hour: number): Fish[] {
  const low = hour < 7.5 || (hour > 16.5 && hour < 19.5), dark = hour >= 19.5 || hour < 5.5
  const list = FISHES.filter((f) => f.rarity < 3 && f.kg[1] < 40 && (where === 'ledge' ? f.ledge : f.where.includes(where)) &&
    (f.hours === 'any' || (f.hours === 'day' ? !dark : f.hours === 'dusk' ? low : low || dark)))
  return list.length ? list : [FISHES[where === 'flat' ? 1 : 0]]
}
/** One named fish an island, taken once each. It comes to a pilot who has landed enough of its kind's neighbours */
export type Legend = { id: string; site: number; fish: string; kg: number; name: string; tale: string; level: number }
export const LEGENDS: Legend[] = [
  { id: 'old_lantern', site: 0, fish: 'snook', kg: 21, level: 3, name: 'Old Lantern', tale: 'Hunts under the pier lights at dusk, one eye clouded white.' },
  { id: 'gold_falls', site: 1, fish: 'mahi', kg: 41, level: 6, name: 'Gold-of-the-Falls', tale: 'Follows fresh water out past the cliffs.' },
  { id: 'root_mother', site: 2, fish: 'grouper', kg: 34, level: 8, name: 'Root Mother', tale: 'Older than the bohíos. She has straightened every hook in Maruva.' },
  { id: 'court_keeper', site: 3, fish: 'permit', kg: 30, level: 10, name: 'The Court Keeper', tale: 'Circles the drowned court at noon and will not be hurried.' },
  { id: 'salt_ghost', site: 4, fish: 'bonefish', kg: 8.4, level: 4, name: 'Salt Ghost', tale: 'A shadow without a fish, they say, on the white flats of Guaní.' },
  { id: 'mist_king', site: 5, fish: 'tarpon', kg: 148, level: 14, name: 'The Mist King', tale: 'Rolls under Itana’s cloud, scales like hand mirrors.' },
  { id: 'cinder', site: 6, fish: 'wahoo', kg: 88, level: 17, name: 'Cinder', tale: 'Runs the warm black water below the caldera.' },
  { id: 'black_spear', site: 7, fish: 'marlin', kg: 660, level: 20, name: 'Black Spear', tale: 'It put its bill through a Spanish launch off Sola. The oak is still in it.' },
]
export const legendById = (id: string) => LEGENDS.find((l) => l.id === id)
export const fishLength = (f: Fish, kg: number) => f.long * Math.cbrt(kg / f.kg[1])
/** Kilograms as a pilot would say them */
export const weigh = (kg: number) => (kg < 10 ? kg.toFixed(1) : Math.round(kg).toString()) + ' kg'
