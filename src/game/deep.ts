// 0.26 The sea floor (Simulation.deep): reefs, wrecks, sunken ruins, sea caves, their chests, pearls and beasts. No three.js here
import type { Pin } from './living'
import type { Prompt, Simulation } from './simulation'

export class Deep {
  constructor(protected readonly sim: Simulation) {}
  update(_dt: number) {}
  prompt(): Pick<Prompt, 'label' | 'use'> | null { return null }
  pins(_r: number, _site?: number): Pin[] { return [] }
}
