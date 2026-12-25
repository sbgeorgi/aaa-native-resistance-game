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
  // the huts are closed rounds; the drawn thatch hangs over the body as overhead rounds, its underside real, and no roof top carries
  house: [[0, 0, 0, 0, 2.95, -0.5, 2.5, 0], [0, 0, 0, 0, 3.55, 1.9, 2.6, 0], [0, 0, 0, 0, 2.6, 2.5, 3.5, 0], [0, 0, 0, 0, 1.4, 3.5, 5.19, 0]],
  bohio: [[0, 0, 0, 0, 3.05, -1, 2.4, 0], [0, 0, 0, 0, 4.15, 1.45, 2.4, 0], [0, 0, 0, 0, 3, 2.4, 3.6, 0], [0, 0, 0, 0, 2, 3.6, 4.8, 0], [0, 0, 0, 0, 0.9, 4.8, 6.7, 0]],
  'bohio-ruin': [ // what still stands of the ring wall, the fallen beam, the heaps and the poles
    [-1.75, -1.7, 0.74, 0.17, 0, -1, 2, 0, -0.83], [-1.17, 0.85, 0.44, 0.66, 0.33, -1, 0.62, 1], [-2.1, 1.7, 0.22, 0.18, 0, -1, 1.4, 0], [-2.5, -1, 0.14, 0.14, 0, -1, 0.6, 0],
    [0.27, -2.75, 0.3, 0.35, 0.08, -1, 2.2, 0], [0.05, -1.38, 0, 0, 0.13, -1, 2, 0], [0.12, -0.05, 0, 0, 0.2, -1, 2.7, 0], [0.88, 0.86, 0, 0, 0.17, -1, 2, 0],
    [2.55, -1.8, 0.5, 0.33, 0.1, -1, 2.5, 0], [2.95, -0.85, 0.25, 0.5, 0.1, -1, 1.3, 0], [3.2, 0.1, 0.27, 0.3, 0.05, -1, 1.2, 0], [2.95, 0.75, 0.18, 0.4, 0.05, -1, 0.6, 0], [-0.2, -0.06, 0.28, 0.07, 0.05, -1, 2, 0],
    [2.45, -0.08, 0.95, 0.13, 0, -1, 2, 0], [1.6, -1.22, 0.45, 0.18, 0, -1, 1.9, 0, 0.66], [1.85, 1.85, 0.5, 0.18, 0, -1, 1.2, 0, -0.82],
  ],
  // the stepped pyramid: four terraces and the roof they end in, the front stair between its flanks and newel posts,
  // and on the roof the corner columns, the dais with its posts and the crown far overhead
  temple: [
    [0, 0, 7.82, 7.82, 0, -2.55, 0.86, 1], [0, 0, 6.99, 6.99, 0, -2.55, 1.72, 1], [0, 0, 6.1, 6.1, 0, -2.55, 2.58, 1], [0, 0, 5.24, 5.24, 0, -2.55, 3.44, 1], [0, 0, 4.38, 4.38, 0, -2.55, 4.3, 1],
    [0, 7.99, 1.7, 3.61, 0, -2.55, 2.21, 1, 0, -0.6], [-2.15, 8, 0.45, 3.75, 0, -2.55, 2.655, 1, 0, -0.6], [2.15, 8, 0.45, 3.75, 0, -2.55, 2.655, 1, 0, -0.6],
    [-2.15, 11.57, 0.42, 0.37, 0, -2.55, 0.75, 0], [2.15, 11.57, 0.42, 0.37, 0, -2.55, 0.75, 0], [-2.8, 11.4, 0.22, 0.42, 0, -2.55, 1.36, 0], [2.8, 11.4, 0.22, 0.42, 0, -2.55, 1.36, 0],
    [-2.82, -2.8, 0.46, 0.46, 0.05, 4.25, 6.85, 0], [2.82, -2.8, 0.46, 0.46, 0.05, 4.25, 6.85, 0], [-2.82, 2.8, 0.46, 0.46, 0.05, 4.25, 6.85, 0], [2.82, 2.8, 0.46, 0.46, 0.05, 4.25, 6.85, 0],
    [-3.6, -3.62, 0.4, 0.38, 0, 4.25, 6.8, 0], [3.6, -3.62, 0.4, 0.38, 0, 4.25, 6.8, 0], [-3.6, 3.62, 0.4, 0.38, 0, 4.25, 6.8, 0], [3.6, 3.62, 0.4, 0.38, 0, 4.25, 6.8, 0],
    [0, -1, 1.5, 1.25, 0, 4.25, 5.1, 1], [0, 0.35, 1.5, 0.12, 0, 4.25, 4.8, 1], [-1.77, -1.37, 0.55, 0.87, 0, 4.25, 6.35, 0], [1.77, -1.37, 0.55, 0.87, 0, 4.25, 6.35, 0],
    [-0.8, -1.05, 0, 0, 0.24, 5.1, 7, 0], [0.8, -1.05, 0, 0, 0.24, 5.1, 7, 0], [0, 0, 3.6, 3.6, 0, 7.5, 9.6, 0], [0, 0, 1.9, 1.9, 0, 9.6, 11.52, 0],
  ],
  Lintel: [[-2.5, 0, 0.8, 0.93, 0, -0.08, 6.97, 0], [2.5, 0, 0.8, 0.93, 0, -0.08, 6.97, 0], [0, 0, 3.7, 0.93, 0, 4.43, 6.97, 0]],
  WatchStone: [[0, 0, 0.82, 0.8, 0.08, -0.18, 0.8, 1], [0, 0, 0.74, 0.74, 0.05, -0.18, 1.1, 1], [0, 0, 0.7, 0.7, 0.05, 1.1, 4.33, 0]], // a low step round the block the stone stands on
  column: [[0, 0, 0.47, 0.47, 0.06, -0.19, 3.67, 0], [0, 0, 0.57, 0.57, 0.05, -0.19, 0.39, 1]], // the shaft on its plinth
  // the deck, the piles (a diver passes beneath, between them), the two ropes and the crate
  pier: [
    [8, 0, 8, 1.57, 0, 0.87, 1.17, 1],
    [0.6, -1.38, 0, 0, 0.2, -3, 2.22, 0], [3, -1.38, 0, 0, 0.2, -3, 2, 0], [5.48, -1.38, 0, 0, 0.2, -3, 2.22, 0], [7.98, -1.38, 0, 0, 0.2, -3, 2, 0], [10.48, -1.38, 0, 0, 0.2, -3, 2.2, 0], [12.98, -1.38, 0, 0, 0.2, -3, 2.1, 0], [15.45, -1.38, 0, 0, 0.2, -3, 3.47, 0],
    [0.55, 1.38, 0, 0, 0.2, -3, 2.22, 0], [3, 1.38, 0, 0, 0.2, -3, 2, 0], [5.48, 1.38, 0, 0, 0.2, -3, 2.22, 0], [7.98, 1.38, 0, 0, 0.2, -3, 2, 0], [10.48, 1.38, 0, 0, 0.2, -3, 2.2, 0], [12.98, 1.38, 0, 0, 0.2, -3, 2.1, 0], [15.45, 1.38, 0, 0, 0.2, -3, 2.22, 0],
    [8, -1.39, 7.72, 0.06, 0, 1.5, 1.62, 0], [8, 1.39, 7.72, 0.06, 0, 1.5, 1.62, 0], [13.65, -0.7, 0.2, 0.2, 0.05, 1.17, 1.8, 1],
  ],
  // an open hull: its floor, the two rails and two thwarts, the narrowing and raised ends, the float and the two booms that hold it
  canoe: [
    [0.03, 0, 0.5, 1.35, 0.3, -0.52, 0.18, 1], [0.03, 0, 0.36, 2.1, 0.22, -0.52, 0.18, 1],
    [-0.62, 0, 0.11, 1.3, 0.08, -0.52, 0.5, 1], [0.68, 0, 0.11, 1.3, 0.08, -0.52, 0.5, 1], [-0.46, -1.85, 0.08, 0.5, 0.06, -0.52, 0.55, 1], [0.52, -1.85, 0.08, 0.5, 0.06, -0.52, 0.55, 1], [-0.46, 1.85, 0.08, 0.5, 0.06, -0.52, 0.55, 1], [0.52, 1.85, 0.08, 0.5, 0.06, -0.52, 0.55, 1],
    [0.03, -0.75, 0.55, 0.17, 0, 0.3, 0.53, 1], [0.03, 1.4, 0.55, 0.1, 0, 0.3, 0.53, 1],
    [0.05, -2.5, 0.3, 0.25, 0.3, -0.45, 0.65, 0], [0.05, 2.5, 0.3, 0.25, 0.3, -0.45, 0.65, 0], [0.03, -3.25, 0.04, 0.2, 0.22, -0.3, 1.29, 0], [0.03, 3.25, 0.04, 0.2, 0.22, -0.3, 1.29, 0],
    [1.83, 0.02, 0, 2.13, 0.2, -0.15, 0.3, 1], [1.3, -0.66, 0.42, 0.08, 0, 0.2, 0.45, 0], [1.3, 1.35, 0.42, 0.08, 0, 0.2, 0.45, 0], [-0.95, -0.27, 0.2, 0.06, 0.03, 0.2, 0.75, 0],
  ],
  fire: [[0, 0, 0, 0, 0.95, -1, 0.2, 1], [0, 0, 0, 0, 0.35, -1, 0.5, 1]], // a low thing to step on: the ring of stones and the logs within it; (village.ts lets its rim fall with the ground)
  weaver: [
    [0, 0, 1.66, 0.65, 0, 0, 0.62, 1], [0.05, 0, 1.4, 0.48, 0, 0, 0.96, 1], [-1.65, -1, 0.15, 0.15, 0, -1.14, 3.26, 0], [1.67, -1, 0.15, 0.15, 0, -1.14, 3.26, 0], [-1.62, 0.98, 0.15, 0.15, 0, -1.14, 2.62, 0], [1.68, 0.98, 0.15, 0.15, 0, -1.14, 2.62, 0],
    [0, 0, 1.7, 1, 0, 2.2, 2.9, 0],
  ],
  pots: [[-0.08, -0.06, 0, 0, 0.53, 0, 0.82, 0], [0.33, 0.12, 0, 0, 0.38, 0, 0.57, 0], [-0.22, 0.14, 0, 0, 0.31, 0, 0.46, 0], [0.14, 0.44, 0, 0, 0.4, 0, 0.25, 1]], // the three jars and the low basket, which is stepped onto
  Vessel: [[0, 0, 0.09, 0, 0.37, 0, 0.89, 0]],
  pennant: [[0, 0, 0, 0, 0.11, 0, 4.7, 0]],
  banner: [[0, 0, 0, 0, 0.08, 0, 2.95, 0]],
  stall: [
    [-1.72, -1.28, 0.07, 0.07, 0, 0, 2.6, 0], [1.72, -1.28, 0.07, 0.07, 0, 0, 2.6, 0], [-1.72, 1.29, 0.07, 0.07, 0, 0, 2.6, 0], [1.72, 1.29, 0.07, 0.07, 0, 0, 2.6, 0],
    [0, 0.95, 1.83, 0.52, 0, 0, 0.95, 0], [1.62, -0.05, 0.4, 0.38, 0.06, 0, 0.55, 0], [2.2, 0.1, 0.3, 0.25, 0.08, 0, 0.5, 0], // counter and crates of goods carry nobody
    [-1.52, -0.58, 0, 0, 0.25, 0, 0.4, 1], [-1.155, -0.88, 0, 0, 0.17, 0, 0.16, 1], [2.1, -0.58, 0, 0, 0.24, 0, 0.3, 1], // what lies low round it is stepped on
    [0, -1.6, 2.05, 0.16, 0, 1.9, 3, 0], [0, 1.6, 2.05, 0.16, 0, 1.9, 3, 0], // the two eaves: they meet the head of one who jumps or comes down a slope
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
