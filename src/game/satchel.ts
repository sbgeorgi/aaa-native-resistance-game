// 0.26 The action bar on keys 1-4 (Simulation.satchel): castable charms and supplies that run out. A charm is a stack item in
// j.inventory (catalog `items`, kind 'Charm'); j.bar names what each key holds. Tidecall, Sunburst and Storm stay on their own keys
import type { Simulation } from './simulation'

export const CHARM_IDS = ['fire_gourd', 'thunder_conch', 'storm_glass', 'glass_ward', 'smoke_bundle', 'snare_vine', 'caiman_whistle', 'breath_pearl'] as const
export type CharmId = (typeof CHARM_IDS)[number]
/** What the bar takes besides charms */
export const SUPPLIES = ['salve', 'tonic', 'bread', 'guava', 'reef_fish', 'leaf', 'pearl'] as const
export const BAR = ['salve', 'fire_gourd', 'thunder_conch', 'glass_ward']
/** cd: seconds until this charm can be used again. sea: it works while swimming, diving or sailing */
export const CHARMS: Record<CharmId, { cd: number; sea: boolean; text: string }> = {
  fire_gourd: { cd: 5, sea: false, text: 'Throw it: a 4 m burst of fire that burns for 4 s.' },
  thunder_conch: { cd: 14, sea: true, text: 'Its note stuns every foe within 7 m.' },
  storm_glass: { cd: 20, sea: true, text: 'Calls five bolts on the nearest foes.' },
  glass_ward: { cd: 18, sea: true, text: 'A shell of sea glass takes the next blows for 8 s.' },
  smoke_bundle: { cd: 20, sea: false, text: 'Foes in the smoke lose you and strike at air.' },
  snare_vine: { cd: 14, sea: false, text: 'Vines hold and wound foes within 5 m.' },
  caiman_whistle: { cd: 30, sea: true, text: 'A caiman answers and hunts beside you for 14 s.' },
  breath_pearl: { cd: 10, sea: true, text: 'Fills your breath and lets you hold it 30 s longer.' },
}
/** One key as the HUD draws it. left/of: cooldown seconds. id is '' for an empty key */
export type SlotView = { id: string; name: string; n: number; left: number; of: number; usable: boolean }

export class Satchel {
  used = 0
  constructor(protected readonly sim: Simulation) {}
  get view(): SlotView[] { return [] }
  /** Key 1-4 pressed (slot 0-3): spends one of the stack and casts it */
  use(_slot: number) { return false }
  /** Put an item on a key; the same item leaves its old key */
  assign(_slot: number, _id: string) {}
  update(_dt: number) {}
}
