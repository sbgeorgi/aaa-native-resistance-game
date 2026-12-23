import type { Zone } from './zones'
import { clamp, ease, mix, span } from './physics'

// The movement library. A pose is one row of numbers (angles in radians, metres); a clip is a few key poses joined by smooth curves.
// Trunk: X < 0 bends forward, Y > 0 turns left, Z > 0 tips left. Arms: raise forward, lift out, twist, bend. Legs: raise forward, out, bend, ankle.
export const HIP = 0, ROT = 3, SPINE = 6, CHEST = 9, HEAD = 12, ARM_L = 15, ARM_R = 21, LEG_L = 27, LEG_R = 31, PLANT = 35, HAND = 36, BLADE = 39, GRIP = 42, TWO = 43, CHANNELS = 44
export type Pose = Float32Array
type Row = [number, number[], number[], number[], number[], number[], number[], number[], number]
export type Clip = (k: number, out: Pose) => void

export function clip(rows: Row[]): Clip {
  const keys = rows.map(([t, hips, trunk, head, l, r, ll, lr, plant]) => {
    const p = new Float32Array(CHANNELS)
    p.set(hips, HIP); p.set(trunk, SPINE); p.set(head, HEAD); p.set(l, ARM_L); p.set(r, ARM_R); p.set(ll, LEG_L); p.set(lr, LEG_R); p[PLANT] = plant
    return { t, p }
  })
  const slope = keys.map((_, i) => {
    const a = keys[Math.max(0, i - 1)], b = keys[Math.min(keys.length - 1, i + 1)], m = new Float32Array(CHANNELS)
    if (i && i < keys.length - 1) for (let c = 0; c < CHANNELS; c++) m[c] = (b.p[c] - a.p[c]) / (b.t - a.t)
    return m
  })
  return (k, out) => {
    const u = clamp(k)
    let i = 0
    while (i < keys.length - 2 && u > keys[i + 1].t) i++
    const a = keys[i], b = keys[i + 1], d = b.t - a.t, t = clamp((u - a.t) / d), t2 = t * t, t3 = t2 * t
    const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2
    for (let c = 0; c < CHANNELS; c++) out[c] = a.p[c] * h0 + slope[i][c] * h1 * d + b.p[c] * h2 + slope[i + 1][c] * h3 * d
  }
}
const O = [0, 0, 0]
export const CLIPS: Record<string, Clip> = {
  // Shoulder roll: arms take the ground, the spine rounds, the legs whip through and the feet find the floor again
  roll: clip([
    [0, [0, -0.08, 0, -0.25, 0, 0], [-0.4, 0.1, 0, -0.2, 0, 0], [-0.1, 0, 0], [1.3, 0.2, 0, 0.5], [1.5, 0.2, 0, 0.4], [0.3, 0, 0.6, 0], [0.7, 0, 0.9, 0], 0.7],
    [0.2, [0, -0.38, -0.05, -1.35, 0.25, 0.2], [-0.65, 0.2, 0, -0.45, 0.1, 0], [-0.6, 0, 0], [1.9, 0.35, 0, 0.9], [2.1, 0.2, 0, 0.7], [1.0, 0, 1.2, -0.4], [0.5, 0, 0.9, -0.5], 0],
    [0.5, [0, -0.6, 0, -3.35, 0.15, 0.25], [-0.75, 0, 0, -0.55, 0, 0], [-0.75, 0, 0], [1.2, 0.35, 0, 1.7], [1.2, 0.3, 0, 1.7], [1.75, 0.1, 2.0, -0.3], [1.55, 0.05, 1.9, -0.3], 0],
    [0.78, [0, -0.5, 0, -5.35, 0, 0.05], [-0.6, 0, 0, -0.35, 0, 0], [-0.2, 0, 0], [0.9, 0.5, 0, 0.9], [0.8, 0.45, 0, 1.0], [1.6, 0.08, 2.05, 0.1], [1.3, 0.05, 2.0, -0.1], 0],
    [1, [0, -0.14, 0, -6.283, 0, 0], [-0.35, 0, 0, -0.15, 0, 0], [0.1, 0, 0], [0.5, 0.3, 0, 0.8], [0.4, 0.3, 0, 0.9], [0.7, 0, 0.9, 0], [0.2, 0, 0.5, 0], 1],
  ]),
  // Side hop (written to the right; mirrored for the left)
  side: clip([
    [0, [0, -0.13, 0, 0, 0, 0.12], [-0.25, 0, 0, -0.1, 0, 0], O, [0.5, 0.4, 0, 0.9], [0.4, 0.3, 0, 1.0], [0.4, 0.1, 0.7, 0], [0.35, 0.05, 0.6, 0], 0.8],
    [0.3, [0.02, 0.02, 0, -0.1, -0.2, -0.42], [-0.3, 0.2, 0.2, -0.15, 0.15, 0.12], [0.1, -0.2, 0.2], [0.4, 1.15, 0, 0.5], [0.7, 0.75, 0, 0.7], [0.1, 0.45, 0.5, -0.4], [0.85, 0.35, 1.1, -0.2], 0],
    [0.65, [0.03, -0.17, 0, -0.12, -0.15, -0.3], [-0.42, 0.15, 0.22, -0.15, 0.1, 0.1], [0.12, -0.15, 0.12], [0.2, 1.25, 0, 0.35], [0.3, 0.5, 0, 0.8], [0.15, 0.5, 0.3, -0.2], [0.75, 0.2, 1.15, 0.1], 0.25],
    [1, [0, -0.12, 0, 0, 0, 0], [-0.2, 0, 0, -0.1, 0, 0], O, [0.5, 0.4, 0, 0.9], [0.45, 0.35, 0, 1.0], [0.3, 0.1, 0.55, 0], [0.4, 0.08, 0.7, 0], 1],
  ]),
  // Back hop, and the back handspring it turns into when you are already flowing
  back: clip([
    [0, [0, -0.12, 0, 0.05, 0, 0], [-0.3, 0, 0, -0.1, 0, 0], O, [0.6, 0.35, 0, 0.9], [0.5, 0.35, 0, 1.0], [0.5, 0, 0.8, 0], [0.4, 0, 0.7, 0], 0.7],
    [0.35, [0, 0.03, 0.03, 0.22, 0, 0], [-0.35, 0.1, 0, -0.2, 0.05, 0], [-0.1, 0, 0], [0.9, 0.7, 0, 0.6], [0.8, 0.7, 0, 0.7], [0.85, 0.05, 0.7, 0.2], [0.35, 0.05, 0.75, 0.1], 0],
    [1, [0, -0.15, 0, 0, 0, 0], [-0.3, 0, 0, -0.12, 0, 0], O, [0.55, 0.35, 0, 0.9], [0.5, 0.35, 0, 1.0], [0.6, 0, 0.8, 0], [0.1, 0, 0.6, 0], 1],
  ]),
  spring: clip([
    [0, [0, -0.2, 0, 0.1, 0, 0], [-0.2, 0, 0, 0, 0, 0], O, [0.5, 0.2, 0, 0.5], [0.5, 0.2, 0, 0.5], [0.7, 0, 1.0, 0], [0.7, 0, 1.0, 0], 0.7],
    [0.24, [0, 0.08, 0, 1.15, 0, 0], [0.35, 0, 0, 0.3, 0, 0], [0.45, 0, 0], [2.25, 0.12, 0, 0.3], [2.25, 0.12, 0, 0.3], [-0.2, 0, 0.2, -0.5], [-0.2, 0, 0.2, -0.5], 0],
    [0.5, [0, 0.12, 0, 3.2, 0, 0], [0.3, 0, 0, 0.25, 0, 0], [0.5, 0, 0], [3.05, 0.1, 0, 0.12], [3.05, 0.1, 0, 0.12], [0.15, 0.05, 0.25, -0.6], [-0.25, 0.05, 0.35, -0.6], 0],
    [0.78, [0, -0.05, 0, 5.2, 0, 0], [-0.3, 0, 0, -0.1, 0, 0], [0.1, 0, 0], [2.2, 0.2, 0, 0.3], [2.2, 0.2, 0, 0.3], [0.9, 0, 0.5, 0.1], [0.75, 0, 0.6, 0.1], 0],
    [1, [0, -0.2, 0, 6.283, 0, 0], [-0.4, 0, 0, -0.15, 0, 0], [0.1, 0, 0], [0.8, 0.3, 0, 0.7], [0.7, 0.3, 0, 0.8], [0.7, 0, 1.0, 0], [0.6, 0, 0.9, 0], 1],
  ]),
  // Speed vault: one palm on the obstacle, hips over it, both legs swung through beside the body
  vault: clip([
    [0, [0, -0.08, 0, -0.18, 0, 0], [-0.25, 0, 0, -0.1, 0, 0], [0.15, 0, 0], [1.15, 0.2, 0, 0.35], [0.5, 0.3, 0, 0.9], [0.2, 0, 0.4, -0.3], [0.9, 0, 1.1, 0], 0.5],
    [0.32, [0.05, 0.12, 0, -0.3, -0.25, -0.75], [-0.35, -0.2, 0.3, -0.1, -0.1, 0.2], [0.25, 0.2, 0.3], [0.55, 0.55, 0, 0.08], [0.5, 1.2, 0, 0.5], [0.9, -0.25, 0.7, -0.4], [1.3, 0.3, 0.9, -0.3], 0],
    [0.62, [0.05, 0.12, 0, 0.12, -0.15, -0.55], [-0.4, -0.1, 0.25, -0.15, 0, 0.12], [0.15, 0.1, 0.2], [-0.35, 0.6, 0, 0.12], [0.6, 1.1, 0, 0.6], [1.35, -0.2, 0.6, 0], [1.2, 0.25, 0.75, 0], 0],
    [1, [0, -0.13, 0, -0.1, 0, 0], [-0.3, 0, 0, -0.1, 0, 0], [0.1, 0, 0], [0.3, 0.4, 0, 0.9], [0.5, 0.4, 0, 0.9], [0.7, 0, 0.6, 0.15], [-0.1, 0, 0.6, -0.2], 1],
  ]),
  // Hip slide: weight on one hip, lead leg long, the other folded under, a hand trailing on the ground
  slide: clip([
    [0, [0, -0.2, 0, 0.15, 0, 0], [-0.3, 0, 0, -0.1, 0, 0], O, [0.5, 0.4, 0, 0.8], [0.2, 0.4, 0, 0.9], [0.8, 0, 0.5, 0], [0.3, 0, 1.0, 0], 0.4],
    [0.25, [0, -0.62, 0, 0.82, -0.12, 0.16], [-0.42, -0.1, 0, -0.2, 0, 0], [-0.22, 0, 0], [0.75, 0.75, 0, 0.6], [-0.75, 0.55, 0, 0.35], [0.72, 0.02, 0.1, 0.15], [1.25, 0.25, 2.05, -0.4], 0],
    [1, [0, -0.64, 0, 0.88, -0.14, 0.18], [-0.46, -0.1, 0, -0.22, 0, 0], [-0.25, 0, 0], [0.7, 0.85, 0, 0.5], [-0.8, 0.6, 0, 0.3], [0.68, 0.02, 0.08, 0.18], [1.25, 0.25, 2.05, -0.4], 0],
  ]),
  // Kick off a trunk or wall: absorb on both feet, then uncoil away
  kick: clip([
    [0, [0, -0.1, 0, 0.35, 0, 0], [-0.4, 0, 0, -0.2, 0, 0], [0.1, 0, 0], [1.3, 0.3, 0, 0.7], [1.2, 0.3, 0, 0.7], [1.75, 0.1, 1.9, 0.2], [1.55, 0.1, 1.8, 0.2], 0],
    [0.35, [0, 0, 0, -0.35, 0.3, 0.1], [0.1, 0.2, 0, 0.1, 0.1, 0], [0.2, 0, 0], [2.3, 0.6, 0, 0.3], [-0.5, 0.7, 0, 0.5], [-0.35, 0.05, 0.25, -0.6], [0.7, 0.05, 1.3, -0.4], 0],
    [1, [0, 0, 0, -0.1, 0, 0], [-0.1, 0, 0, 0, 0, 0], O, [1.0, 0.8, 0, 0.6], [0.8, 0.8, 0, 0.7], [0.5, 0, 0.8, -0.3], [0.9, 0, 1.1, -0.3], 0],
  ]),
  // Heavy landing: down on one knee with a fist to the ground, then up
  smash: clip([
    [0, [0, -0.3, 0, -0.1, 0, 0], [-0.5, 0, 0, -0.25, 0, 0], [0.1, 0, 0], [0.4, 1.0, 0, 0.6], [1.0, 0.1, 0, 0.3], [1.3, 0.1, 1.7, 0.1], [0.5, 0.1, 1.5, -0.3], 0.3],
    [0.22, [0, -0.52, 0, -0.18, 0, 0], [-0.72, -0.15, 0, -0.35, -0.1, 0], [0.2, 0, 0], [-0.3, 1.25, 0, 0.35], [1.05, 0.02, 0, 0.1], [1.75, 0.18, 2.15, 0.15], [0.35, 0.1, 1.95, -0.5], 0],
    [0.5, [0, -0.5, 0, -0.16, 0, 0], [-0.62, -0.1, 0, -0.3, -0.05, 0], [0.4, 0, 0], [-0.2, 1.1, 0, 0.4], [1.0, 0.02, 0, 0.15], [1.7, 0.16, 2.1, 0.15], [0.35, 0.1, 1.9, -0.5], 0],
    [1, [0, -0.05, 0, 0, 0, 0], [-0.15, 0, 0, -0.05, 0, 0], O, [0.15, 0.25, 0, 0.4], [0.2, 0.2, 0, 0.5], [0.3, 0, 0.3, 0], [0, 0, 0.2, 0], 1],
  ]),
  // Skid: the lead leg brakes, hips sit back, arms go wide
  skid: clip([
    [0, [0, -0.06, 0, 0.05, 0, 0], [-0.2, 0, 0, -0.1, 0, 0], O, [0.4, 0.5, 0, 0.7], [0.3, 0.5, 0, 0.8], [0.7, 0, 0.3, 0.1], [0, 0, 0.5, 0], 0.4],
    [0.35, [0, -0.2, 0.05, 0.32, 0.55, 0], [-0.42, -0.3, 0, -0.2, -0.2, 0], [0.05, -0.1, 0], [0.9, 0.95, 0, 0.5], [-0.4, 0.9, 0, 0.5], [0.75, 0.08, 0.28, 0.1], [0.2, 0.15, 0.95, -0.2], 0],
    [1, [0, -0.05, 0, 0, 0, 0], [-0.1, 0, 0, -0.05, 0, 0], O, [0.1, 0.2, 0, 0.4], [0.1, 0.2, 0, 0.45], [0.2, 0, 0.3, 0], [0, 0, 0.2, 0], 1],
  ]),
  mantle: clip([
    [0, [0, 0, 0.05, 0.05, 0, 0], [-0.1, 0, 0, 0, 0, 0], [0.4, 0, 0], [2.6, 0.15, 0, 0.5], [2.6, 0.15, 0, 0.5], [0.4, 0, 0.7, -0.3], [0.8, 0, 1.2, -0.3], 0],
    [0.4, [0, 0.02, 0, -0.35, 0, 0], [-0.45, 0, 0, -0.25, 0, 0], [0.2, 0, 0], [1.0, 0.35, 0, 1.5], [1.0, 0.35, 0, 1.5], [0.1, 0, 0.5, -0.5], [1.9, 0.15, 2.0, -0.1], 0],
    [0.7, [0, -0.08, 0, -0.35, 0, 0], [-0.55, 0, 0, -0.25, 0, 0], [0.2, 0, 0], [0.35, 0.3, 0, 0.3], [0.4, 0.3, 0, 0.35], [0.3, 0, 1.0, -0.3], [1.6, 0.08, 1.7, 0.1], 0.3],
    [1, [0, -0.02, 0, 0, 0, 0], [-0.1, 0, 0, 0, 0, 0], O, [0, 0.12, 0, 0.3], [0, 0.12, 0, 0.3], [0, 0, 0.1, 0], [0.1, 0, 0.2, 0], 1],
  ]),
  // Up from the back (sit, tuck, rise) and up from the front (press, knee through, rise)
  riseBack: clip([
    [0, [0, -0.8, 0, 1.5, 0, 0], [0, 0, 0, 0, 0, 0], [-0.1, 0, 0], [0.1, 0.5, 0, 0.3], [0.1, 0.5, 0, 0.3], [0.15, 0.1, 0.2, -0.4], [0.3, 0.1, 0.5, -0.3], 0],
    [0.35, [0, -0.72, 0, 0.75, 0, 0.1], [-0.6, 0.2, 0, -0.35, 0.1, 0], [-0.25, 0, 0], [0.5, 0.4, 0, 0.7], [-0.85, 0.35, 0, 0.15], [1.2, 0.1, 1.9, 0], [0.9, 0.15, 1.5, -0.1], 0],
    [0.68, [0, -0.44, 0, 0, 0, 0], [-0.85, 0, 0, -0.35, 0, 0], [0.2, 0, 0], [0.9, 0.25, 0, 0.6], [0.7, 0.25, 0, 0.5], [1.75, 0.1, 2.05, 0.2], [0.9, 0.1, 1.6, 0], 0.5],
    [1, [0, -0.04, 0, 0, 0, 0], [-0.12, 0, 0, -0.05, 0, 0], O, [0.2, 0.2, 0, 0.5], [0.2, 0.2, 0, 0.5], [0.2, 0, 0.2, 0], [0, 0, 0.2, 0], 1],
  ]),
  riseFront: clip([
    [0, [0, -0.8, 0, -1.5, 0, 0], [0, 0, 0, 0, 0, 0], [0.2, 0.4, 0], [1.3, 0.55, 0, 2.0], [1.3, 0.55, 0, 2.0], [0, 0.1, 0.15, -0.6], [0, 0.1, 0.25, -0.6], 0],
    [0.35, [0, -0.58, 0, -1.12, 0, 0], [0.12, 0, 0, 0.05, 0, 0], [0.45, 0, 0], [1.42, 0.25, 0, 0.35], [1.42, 0.25, 0, 0.35], [0.25, 0.05, 0.9, -0.5], [0.05, 0.05, 0.4, -0.6], 0],
    [0.68, [0, -0.46, 0, -0.3, 0, 0], [-0.55, 0, 0, -0.2, 0, 0], [0.3, 0, 0], [1.0, 0.2, 0, 0.3], [0.6, 0.25, 0, 0.7], [1.85, 0.12, 2.0, 0.2], [0.2, 0.08, 1.55, -0.5], 0.4],
    [1, [0, -0.04, 0, 0, 0, 0], [-0.12, 0, 0, -0.05, 0, 0], O, [0.2, 0.2, 0, 0.5], [0.2, 0.2, 0, 0.5], [0.2, 0, 0.2, 0], [0, 0, 0.2, 0], 1],
  ]),
}
export const MIRROR_SIDE = (p: Pose) => {
  for (const c of [0, 4, 5, 7, 8, 10, 11, 13, 14]) p[c] = -p[c]
  for (let i = 0; i < 6; i++) { const t = p[ARM_L + i]; p[ARM_L + i] = p[ARM_R + i]; p[ARM_R + i] = t }
  for (let i = 0; i < 4; i++) { const t = p[LEG_L + i]; p[LEG_L + i] = p[LEG_R + i]; p[LEG_R + i] = t }
}

// Blade work is written as the path of the fist (from the chest: x right, y up, z back) and where the blade points. The arm is solved to
// follow it, so each cut is one continuous arc whatever the weapon. Trunk: [spine X, Y, chest X, Y, hips Y, hips Z]
type Cut = { fist: number[]; blade: number[]; body: number[]; two: number }
const cut = (fist: number[], blade: number[], body: number[], two = 0): Cut => ({ fist, blade, body, two })
export const CUTS: Record<Zone, Cut[]> = {
  top: [cut([0.12, 0.52, 0.06], [-0.1, 0.55, 0.83], [0.2, -0.1, 0.16, -0.08, 0.02, 0.05], 1), cut([0.04, 0.26, -0.46], [-0.02, 0.42, -0.9], [-0.2, 0.02, -0.16, 0, -0.05, -0.1], 1), cut([-0.08, -0.26, -0.4], [-0.1, -0.72, -0.68], [-0.52, 0.12, -0.3, 0.08, -0.16, -0.16], 1), cut([0, -0.16, -0.36], [-0.1, 0.2, -0.97], [-0.24, 0, -0.1, 0, -0.1, -0.06], 0.4)],
  right: [cut([0.5, 0.14, 0.16], [0.62, 0.35, 0.7], [-0.06, -0.52, 0.04, -0.46, -0.05, 0.05]), cut([0.26, 0.1, -0.46], [0.3, 0.06, -0.95], [-0.14, 0.02, -0.08, 0.02, -0.09, -0.12]), cut([-0.34, 0.03, -0.3], [-0.94, 0.02, -0.33], [-0.2, 0.6, -0.1, 0.46, -0.11, -0.14]), cut([-0.12, -0.02, -0.36], [-0.6, 0.35, -0.7], [-0.16, 0.24, -0.06, 0.18, -0.09, -0.05])],
  left: [cut([-0.28, 0.18, -0.16], [-0.72, 0.36, 0.58], [-0.08, 0.58, 0, 0.46, -0.05, 0.05]), cut([0.06, 0.12, -0.5], [-0.22, 0.06, -0.97], [-0.14, 0.05, -0.08, 0.02, -0.09, -0.12]), cut([0.54, 0.1, -0.16], [0.95, 0.02, -0.28], [-0.12, -0.56, -0.02, -0.44, -0.1, -0.12]), cut([0.3, 0, -0.32], [0.3, 0.4, -0.86], [-0.14, -0.16, -0.06, -0.12, -0.09, -0.04])],
  low: [cut([0.4, -0.26, 0.14], [0.68, -0.3, 0.66], [-0.36, -0.42, -0.1, -0.3, -0.24, 0.04]), cut([0.2, -0.38, -0.38], [0.18, -0.46, -0.87], [-0.56, 0, -0.22, 0, -0.32, -0.1]), cut([-0.32, -0.3, -0.26], [-0.86, -0.3, -0.4], [-0.5, 0.5, -0.18, 0.36, -0.3, -0.12]), cut([-0.05, -0.15, -0.36], [-0.4, 0.2, -0.88], [-0.28, 0.15, -0.1, 0.1, -0.16, -0.04])],
  thrust: [cut([0.26, -0.06, 0.16], [-0.06, 0.06, -1], [-0.02, -0.46, 0.02, -0.4, -0.08, 0.12]), cut([0.06, 0.14, -0.56], [-0.02, 0.03, -1], [-0.26, 0.2, -0.14, 0.24, -0.16, -0.24]), cut([0.05, 0.13, -0.55], [-0.02, 0.02, -1], [-0.28, 0.22, -0.14, 0.24, -0.17, -0.24]), cut([0.18, -0.02, -0.34], [-0.15, 0.3, -0.94], [-0.16, 0, -0.06, 0, -0.1, -0.05])],
}
export const READY = cut([0.2, -0.05, -0.33], [-0.22, 0.6, -0.77], [-0.1, -0.2, -0.05, -0.14, -0.09, 0])
export const GUARDS: Record<Zone, Cut> = {
  top: cut([0.2, 0.4, -0.24], [-0.96, 0.2, -0.18], [-0.08, -0.1, 0.02, -0.08, -0.08, 0.02], 0.9),
  right: cut([0.36, 0.1, -0.26], [0.12, 0.96, -0.24], [-0.14, -0.34, -0.04, -0.2, -0.11, 0]),
  left: cut([-0.16, 0.12, -0.36], [-0.12, 0.96, -0.22], [-0.14, 0.34, -0.04, 0.22, -0.11, 0]),
  low: cut([0.12, -0.24, -0.37], [-0.5, -0.66, -0.56], [-0.36, -0.08, -0.12, 0, -0.24, 0]),
  thrust: cut([0.06, 0.04, -0.39], [-0.08, 0.93, -0.36], [-0.1, -0.14, -0.04, -0.06, -0.09, 0], 1),
}
export function hold(c: Cut, out: Pose, w: number, power = 1) {
  if (w < 0.002) return
  for (let i = 0; i < 3; i++) { out[HAND + i] = mix(out[HAND + i], c.fist[i], out[GRIP] > 0.02 ? w : 1); out[BLADE + i] = mix(out[BLADE + i], c.blade[i], out[GRIP] > 0.02 ? w : 1) }
  out[GRIP] = Math.max(out[GRIP], w); out[TWO] = mix(out[TWO], c.two, w)
  out[SPINE] = mix(out[SPINE], c.body[0] * power, w); out[SPINE + 1] = mix(out[SPINE + 1], c.body[1] * power, w)
  out[CHEST] = mix(out[CHEST], c.body[2] * power, w); out[CHEST + 1] = mix(out[CHEST + 1], c.body[3] * power, w)
  out[HIP + 1] += c.body[4] * power * w; out[HIP + 2] += c.body[5] * power * w
  out[HEAD + 1] -= (c.body[1] + c.body[3]) * 0.62 * power * w; out[HEAD] -= (c.body[0] + c.body[2]) * 0.55 * power * w // eyes stay on the target
}
const T0 = [0, 0.16, 0.36, 1]
const blend: Cut = cut([0, 0, 0], [0, 0, 0], [0, 0, 0, 0, 0, 0])
// k: 0 where the blade starts to fall, about 0.16 on the target, 0.36 follow-through, 1 back on guard
export function swing(zone: Zone, k: number, out: Pose, w: number, power = 1) {
  const c = CUTS[zone], u = clamp(k)
  let i = 0
  while (i < 2 && u > T0[i + 1]) i++
  const raw = clamp((u - T0[i]) / (T0[i + 1] - T0[i])), t = i === 0 ? raw * raw * (1.6 - 0.6 * raw) : i === 1 ? 1 - (1 - raw) * (1 - raw) : ease(raw)
  const mixIn = (a: number[], b: number[], o: number[]) => { for (let n = 0; n < o.length; n++) o[n] = mix(a[n], b[n], t) }
  mixIn(c[i].fist, c[i + 1].fist, blend.fist); mixIn(c[i].blade, c[i + 1].blade, blend.blade); mixIn(c[i].body, c[i + 1].body, blend.body)
  blend.two = mix(c[i].two, c[i + 1].two, t)
  if (i === 1) for (let n = 0; n < 3; n++) blend.fist[n] += (n === 2 ? -0.07 : 0) * Math.sin(raw * Math.PI) // the arc bulges out, it does not cut the corner
  hold(blend, out, w, power)
}

// What people do when they are not fighting. Loops written straight as functions of time.
type Loop = (t: number, seed: number, p: Pose) => void
const arm = (p: Pose, r: boolean, flex: number, out: number, bend: number, turn = 0) => { const a = r ? ARM_R : ARM_L; p[a] = flex; p[a + 1] = out; p[a + 2] = turn; p[a + 3] = bend }
const legs = (p: Pose, l: number[], r: number[]) => { p.set(l, LEG_L); p.set(r, LEG_R); p[PLANT] = 0 }
export const ACTS: Record<string, Loop> = {
  talk: (t, s, p) => {
    const a = Math.sin(t * 2.3 + s), b = Math.sin(t * 1.7 + s * 2), beat = Math.max(0, Math.sin(t * 0.7 + s))
    arm(p, true, 0.75 + a * 0.28 * beat, 0.18, 1.25 + b * 0.35, -0.2 + a * 0.3); arm(p, false, 0.4 + b * 0.25 * beat, 0.16, 1.0 + a * 0.3, 0.1)
    p[HEAD] += Math.sin(t * 3.1 + s) * 0.05; p[HEAD + 1] += b * 0.12; p[SPINE + 1] += a * 0.05
  },
  listen: (t, s, p) => { arm(p, false, 0.62, -0.12, 1.75, 0.5); arm(p, true, 0.6, -0.05, 1.72, 0.45); p[HEAD] += Math.max(0, Math.sin(t * 1.9 + s)) * 0.1 - 0.03; p[HEAD + 2] += Math.sin(t * 0.4 + s) * 0.09 },
  wave: (t, _, p) => { arm(p, true, 2.55, 0.5, 0.7 + Math.sin(t * 9) * 0.32, Math.sin(t * 9) * 0.22); p[SPINE + 2] += 0.06; p[HEAD + 2] += 0.08; p[HEAD] += 0.05 },
  hail: (t, _, p) => { arm(p, true, 0.35, 0.12, 2.3, -0.75); p[SPINE] -= 0.22 + 0.08 * Math.sin(t * 2); p[HEAD] -= 0.16 },
  cower: (t, s, p) => { const j = Math.sin(t * 19 + s) * 0.02; arm(p, true, 2.05 + j, 0.32, 2.25); arm(p, false, 2.2 - j, 0.35, 2.2); p[HIP + 1] -= 0.42; p[SPINE] -= 0.62; p[CHEST] -= 0.3; p[HEAD] -= 0.4 },
  carry: (t, s, p) => { arm(p, true, 0.72, 0.06, 1.12, 0.2); arm(p, false, 0.72, 0.06, 1.12, 0.2); p[SPINE] += 0.1 + Math.sin(t * 2 + s) * 0.01 },
  jar: (t, s, p) => { arm(p, true, 2.75, 0.24, 0.95); arm(p, false, 0.1, 0.24, 0.35); p[HEAD] += 0.02; p[SPINE + 2] += Math.sin(t * 1.4 + s) * 0.02 },
  sit: (t, s, p) => { p[HIP + 1] -= 0.76; p[SPINE] -= 0.2; p[ROT] += 0.12; legs(p, [1.3, 0.55, 2.15, 0], [1.25, 0.6, 2.05, 0]); arm(p, true, 0.55, 0.22, 0.75 + Math.sin(t * 0.8 + s) * 0.06); arm(p, false, 0.5, 0.25, 0.8) },
  sweep: (t, _, p) => { const a = Math.sin(t * 2.4); arm(p, true, 0.95 + a * 0.12, -0.05, 0.75, 0.2); arm(p, false, 0.7 - a * 0.1, 0.02, 0.95, 0.1); p[SPINE] -= 0.3; p[SPINE + 1] += a * 0.34; p[CHEST + 1] += a * 0.2; p[HEAD] += 0.02 },
  pound: (t, _, p) => { const k = 0.5 + 0.5 * Math.sin(t * 4.2), hit = Math.pow(1 - k, 3); arm(p, true, 1.0 + k * 0.95, -0.02, 0.8 + k * 0.5, 0.15); arm(p, false, 1.0 + k * 0.95, -0.02, 0.8 + k * 0.5, 0.15); p[SPINE] -= 0.36 - k * 0.24; p[HIP + 1] -= 0.05 + hit * 0.05; p[HEAD] -= 0.1 },
  kneel: (t, s, p) => { const a = Math.sin(t * 3 + s); p[HIP + 1] -= 0.5; p[SPINE] -= 0.5; p[CHEST] -= 0.2; legs(p, [1.55, 0.15, 2.0, 0.1], [0.05, 0.1, 1.75, -0.6]); arm(p, true, 1.05 + a * 0.18, 0.02, 0.55 + a * 0.2); arm(p, false, 0.9 - a * 0.16, 0.05, 0.6); p[HEAD] -= 0.12 },
  dance: (t, s, p) => {
    const b = t * 5.2 + s, a = Math.sin(b), c = Math.sin(b * 0.5)
    p[HIP + 1] -= 0.06 + 0.05 * Math.abs(a); p[ROT + 1] += c * 0.45; p[ROT + 2] += a * 0.09; p[SPINE + 2] -= a * 0.13; p[SPINE + 1] -= c * 0.3; arm(p, true, 1.5 + c * 1.1, 0.5 + 0.2 * a, 0.7 + 0.3 * a); arm(p, false, 1.5 - c * 1.1, 0.5 - 0.2 * a, 0.7 - 0.3 * a); p[HEAD + 2] += a * 0.1
  },
  laugh: (t, s, p) => { const j = Math.abs(Math.sin(t * 9 + s)); p[SPINE] += 0.12 - j * 0.09; p[HEAD] += 0.24 - j * 0.08; arm(p, true, 0.5, 0.06, 1.9, 0.4); arm(p, false, 0, 0.35, 1.35, -0.4) },
  point: (t, s, p) => { arm(p, true, 1.45, 0.16, 0.12 + Math.sin(t * 2 + s) * 0.04); p[SPINE + 1] += 0.16; p[HEAD] += 0.05 },
  hip: (t, s, p) => { arm(p, true, -0.22, 0.62, 1.65, 0.75); p[SPINE + 2] += 0.05 + 0.02 * Math.sin(t * 0.7 + s); p[ROT + 2] -= 0.06 },
  neck: (t, s, p) => { arm(p, true, 2.2, 0.55, 2.2, 0.1 + Math.sin(t * 2.4 + s) * 0.14); p[HEAD + 2] += 0.16; p[HEAD] -= 0.08 },
  stretch: (t, s, p) => { const k = 0.5 + 0.5 * Math.sin(t * 1.1 + s); arm(p, true, 2.4 + k * 0.55, 0.3, 0.5 * (1 - k)); arm(p, false, 2.4 + k * 0.55, 0.3, 0.5 * (1 - k)); p[SPINE] += 0.14 * k; p[HEAD] += 0.24 * k; p[HIP + 1] += 0.012 * k },
  shade: (t, s, p) => { arm(p, true, 1.75, 0.35, 2.05, -0.1); p[HEAD + 1] += Math.sin(t * 0.5 + s) * 0.5; p[HEAD] += 0.05 },
  scold: (t, s, p) => { const a = Math.max(0, Math.sin(t * 6 + s)); arm(p, true, 1.25 + a * 0.3, 0.12, 1.15 - a * 0.35); arm(p, false, -0.2, 0.6, 1.6, 0.7); p[SPINE] -= 0.12; p[HEAD] -= 0.05 },
}
export const IDLES = ['hip', 'neck', 'stretch', 'shade', 'listen'] as const

// Water. The crawl's arms turn a full circle (press down under the body, recover over it); slow swimmers use breaststroke, divers a dolphin kick.
export function swimPose(cycle: number, speed: number, deep: number, vy: number, p: Pose) {
  const c = cycle * Math.PI * 2, fast = span(1.4, 3.2, speed) * (1 - deep), glide = (1 - fast) * (1 - deep), go = span(0.25, 1.1, speed), q = new Float32Array(CHANNELS), set = (w: number) => { for (let i = 0; i < CHANNELS; i++) p[i] += q[i] * w; q.fill(0) }
  p.fill(0)
  if (go * fast > 0.002) {
    q[ROT] = -1.4; q[ROT + 2] = Math.sin(c) * 0.5; q[HIP + 1] = -0.3; q[SPINE] = 0.1
    for (const r of [0, 1]) {
      const u = (cycle + r * 0.5) % 1, pull = u < 0.56, a = pull ? mix(3.0, -0.25, ease(u / 0.56)) : mix(-0.25, -3.28, ease((u - 0.56) / 0.44)), l = r ? ARM_R : ARM_L
      q[l] = a; q[l + 1] = pull ? 0.12 : 0.12 + 0.5 * Math.sin(((u - 0.56) / 0.44) * Math.PI); q[l + 3] = pull ? 0.15 + 0.85 * Math.sin((u / 0.56) * Math.PI) : 0.3 + 1.05 * Math.sin(((u - 0.56) / 0.44) * Math.PI)
      const f = Math.sin(c * 3 + r * Math.PI), g = r ? LEG_R : LEG_L
      q[g] = f * 0.24; q[g + 2] = 0.12 + Math.max(0, -f) * 0.42; q[g + 3] = -0.75
    }
    q[HEAD] = 0.42; q[HEAD + 1] = Math.pow(Math.max(0, Math.sin(c)), 5) * 1.05
    set(go * fast)
  }
  if (go * glide > 0.002) {
    const u = cycle, out = ease(u / 0.3) * (1 - span(0.3, 0.5, u)), tuck = span(0.28, 0.46, u) * (1 - span(0.52, 0.72, u)), shoot = 1 - Math.max(out, tuck), kick = span(0.4, 0.56, u) * (1 - span(0.56, 0.74, u))
    q[ROT] = -1.26 + tuck * 0.42; q[HIP + 1] = -0.34 + tuck * 0.05; q[HEAD] = 0.35 + tuck * 0.4
    for (const l of [ARM_L, ARM_R]) { q[l] = 2.95 * shoot + 2.2 * out + 1.5 * tuck; q[l + 1] = 0.08 + out * 0.95 + tuck * 0.12; q[l + 3] = 0.1 + tuck * 1.8 + out * 0.4 }
    for (const l of [LEG_L, LEG_R]) { q[l] = kick * 0.9; q[l + 1] = 0.05 + kick * 0.55; q[l + 2] = 0.1 + kick * 1.7; q[l + 3] = -0.7 + kick * 0.9 }
    set(go * glide)
  }
  if (go * deep > 0.002) {
    const w = (d: number) => Math.sin(c * 1.4 - d)
    q[ROT] = -1.42 + w(0) * 0.12 + clamp(vy * 0.24, -0.75, 0.75); q[HIP + 1] = -0.45 + w(0.4) * 0.03; q[SPINE] = w(0.7) * 0.16; q[CHEST] = w(1.1) * 0.1; q[HEAD] = 0.3 - w(1.4) * 0.12
    for (const l of [ARM_L, ARM_R]) { q[l] = 2.98 + w(1.6) * 0.06; q[l + 1] = 0.02; q[l + 3] = 0.05 }
    for (const l of [LEG_L, LEG_R]) { q[l] = -w(-0.8) * 0.3; q[l + 2] = 0.16 + Math.max(0, w(-1.7)) * 0.75; q[l + 3] = -0.95 }
    set(go * deep)
  }
  if (go < 0.998) {
    q[ROT] = -0.18 + clamp(vy * 0.1, -0.3, 0.2); q[HIP + 1] = -0.55 + Math.sin(c * 2) * 0.03; q[SPINE] = -0.08; q[HEAD] = 0.14
    for (const r of [0, 1]) { const s = Math.sin(c * 2 + r * 0.6), l = r ? ARM_R : ARM_L, g = r ? LEG_R : LEG_L, k = c * 1.5 + r * Math.PI; q[l] = 0.62 + Math.cos(c * 2) * 0.2; q[l + 1] = 0.85 + s * 0.3; q[l + 3] = 0.55 + s * 0.15; q[l + 2] = s * 0.35; q[g] = 0.7 + Math.sin(k) * 0.35; q[g + 1] = 0.25 + Math.cos(k) * 0.2; q[g + 2] = 0.95 + Math.cos(k) * 0.45; q[g + 3] = -0.3 }
    set(1 - go)
  }
}
