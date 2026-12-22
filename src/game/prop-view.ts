// 0.26 Draws Simulation.props and what events place (three.js side)
import type * as T from 'three'
import type { Simulation } from './simulation'

export class PropView {
  constructor(protected readonly scene: T.Object3D, protected readonly low: boolean) {}
  sync(_sim: Simulation, _dt: number, _camera: T.Camera) {}
  dispose() {}
}
