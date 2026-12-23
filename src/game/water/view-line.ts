// Draws the deep line: rope, plates, weight and the light on the next plate. WaterView owns one and hands it the model loader.
import type * as T from 'three'
import type { Simulation } from '../simulation'

export type Put = (id: string, x: number, y: number, z: number, ry?: number, rx?: number, rz?: number, s?: number) => T.Object3D | null
export class LineView {
  constructor(readonly root: T.Object3D, readonly put: Put, readonly low: boolean) {}
  sync(s: Simulation, dt: number) {
    void s
    void dt
  }
  dispose() {}
}
