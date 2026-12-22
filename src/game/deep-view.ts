// 0.26 Draws the sea floor: corals, wrecks, ruins, light, bubbles, and what Simulation.deep holds (three.js side)
import type * as T from 'three'
import type { Simulation } from './simulation'

export class DeepView {
  constructor(protected readonly scene: T.Object3D, protected readonly low: boolean) {}
  sync(_sim: Simulation, _dt: number, _camera: T.Camera) {}
  dispose() {}
}
