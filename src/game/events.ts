// 0.26 Things that happen near you (Simulation.events): landings, runners, captives, cursed cairns, hunters
import type { Pin } from './living'
import type { Prompt, Simulation } from './simulation'

/** One line under the quest while it runs. left: seconds, absent when it has no clock */
export type EventView = { id: string; name: string; goal: string; n: number; of: number; left?: number }
export class Events {
  completed = 0
  constructor(protected readonly sim: Simulation) {}
  /** The running event, for the HUD */
  get view(): EventView | null { return null }
  /** An event owns the current fight: packs and wild places start nothing */
  get busy() { return false }
  update(_free: boolean, _dt: number) {}
  prompt(): Pick<Prompt, 'label' | 'use'> | null { return null }
  pins(_r: number, _site?: number): Pin[] { return [] }
}
