// 0.26 Three rolling contracts and the kill streak (Simulation.contracts). Life.did() reports every deed here
import type { Deed, DeedInfo } from './living'
import type { Simulation } from './simulation'
import type { Point } from './world'

export type ContractView = { id: string; title: string; n: number; of: number; reward: string }
export class Contracts {
  completed = 0
  /** Kills in a row and the seconds left to add one (of `window`) */
  streak = { n: 0, left: 0, window: 7, best: 0 }
  constructor(protected readonly sim: Simulation) {}
  get view(): ContractView[] { return [] }
  /** Move speed and XP factors the streak gives now */
  get haste() { return 1 }
  get zeal() { return 1 }
  did(_deed: Deed, _at: Point, _info: DeedInfo) {}
  update(_dt: number) {}
}
