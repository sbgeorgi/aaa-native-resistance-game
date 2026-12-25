// The solid shapes of the village's and the temples' models: plain numbers, measured on the drawn meshes (node tools/shape-fit.cjs compares them).
// Rules only, no three.js: the native game takes this file as it is.
import { part, reach, type Part } from './solids'
import { WILD_SHAPES } from './shapes-wild'

/** One piece of a model at size 1 in the model's own axes (metres, y up, its front to +z):
 *  [x, z, half width, half depth, corner radius, underside, top, carries a body (1) or not (0), turn, rise of the top a metre along z, fall of the top at the rim]
 *  A round post or a round hut has no half width and depth. The last four may be left out */
export type Piece = readonly number[]
export const SHAPES: Record<string, readonly Piece[]> = {
  ...WILD_SHAPES,
  stall: [
    [-1.72, -1.28, 0.07, 0.07, 0, 0, 2.6, 0], [1.72, -1.28, 0.07, 0.07, 0, 0, 2.6, 0], [-1.72, 1.29, 0.07, 0.07, 0, 0, 2.6, 0], [1.72, 1.29, 0.07, 0.07, 0, 0, 2.6, 0],
    [0, 0.92, 1.8, 0.51, 0, 0, 0.95, 1], [-1.4, -0.7, 0.4, 0.3, 0, 0, 0.8, 1], [1.88, -0.2, 0.68, 0.6, 0, 0, 0.8, 1],
  ],
}
/** The parts of a model that stands at (x, y, z) turned by `yaw` (three's rotation.y) and `size` times as large; none for a model without a shape */
export function shape(name: string, x: number, y: number, z: number, yaw: number, size: number): Part[] {
  const c = Math.cos(yaw), s = Math.sin(yaw), out: Part[] = []
  for (const q of SHAPES[name] ?? []) {
    const o = part(x + size * (q[0] * c + q[1] * s), z + size * (q[1] * c - q[0] * s), q[2] * size, q[3] * size, q[4] * size, yaw + (q[8] ?? 0), y + q[5] * size, y + q[6] * size, q[7] === 1)
    o.tilt = q[9] ?? 0
    o.dome = (q[10] ?? 0) * size
    out.push(o)
  }
  return out
}
/** Radius of the circle round (x, z) that holds all parts */
export function around(parts: Part[], x: number, z: number) {
  let r = 0
  for (const o of parts) r = Math.max(r, Math.hypot(o.x - x, o.z - z) + reach(o))
  return r
}
/** Height of the highest part */
export function height(parts: Part[]) {
  let h = -99
  for (const o of parts) h = Math.max(h, o.hi)
  return h
}
