import type { Zone } from './zones'
import { clamp, ease, mix, span } from './physics'

// The movement library. A pose is one row of numbers (angles in radians, metres); a clip is a few key poses joined by smooth curves.
// Trunk: X < 0 bends forward, Y > 0 turns left, Z > 0 tips left. Arms: raise forward, lift out, twist, bend. Legs: raise forward, out, bend, ankle.
// An arm row may carry two more numbers: where that side's planted foot is set, wider and further forward than it would stand by itself.
export const STEP = 4
export const HIP = 0, ROT = 3, SPINE = 6, CHEST = 9, HEAD = 12, ARM_L = 15, ARM_R = 21, LEG_L = 27, LEG_R = 31, PLANT = 35, HAND = 36, BLADE = 39, GRIP = 42, TWO = 43, CHANNELS = 44
export type Pose = Float32Array
// The last entry, for a tool held in the hands: fist x, y, z, blade x, y, z, grip, two-handed
type Row = [number, number[], number[], number[], number[], number[], number[], number[], number, number[]?]
export type Clip = (k: number, out: Pose) => void

export function clip(rows: Row[]): Clip {
  const keys = rows.map(([t, hips, trunk, head, l, r, ll, lr, plant, tool]) => {
    const p = new Float32Array(CHANNELS)
    p.set(hips, HIP); p.set(trunk, SPINE); p.set(head, HEAD); p.set(l, ARM_L); p.set(r, ARM_R); p.set(ll, LEG_L); p.set(lr, LEG_R); p[PLANT] = plant
    if (tool) p.set(tool, HAND)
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
  // Somersault: knees to the chest, one full turn, then the body opens to spot the ground
  flip: clip([
    [0, [0, 0, 0, 0.05, 0, 0], [0.05, 0, 0, 0, 0, 0], [-0.1, 0, 0], [2.3, 0.25, 0, 0.5], [2.3, 0.25, 0, 0.5], [0.35, 0, 0.5, -0.5], [0.1, 0, 0.6, -0.6], 0],
    [0.22, [0, 0.1, 0, -1.1, 0, 0], [-0.6, 0, 0, -0.35, 0, 0], [-0.5, 0, 0], [1.4, 0.15, 0, 1.2], [1.4, 0.15, 0, 1.2], [1.7, 0.05, 2.0, -0.4], [1.55, 0.05, 1.95, -0.4], 0],
    [0.55, [0, 0.12, 0, -3.7, 0, 0], [-0.75, 0, 0, -0.45, 0, 0], [-0.6, 0, 0], [1.2, 0.2, 0, 1.7], [1.2, 0.2, 0, 1.7], [2.0, 0.08, 2.25, -0.5], [1.9, 0.08, 2.2, -0.5], 0],
    [0.82, [0, 0.06, 0, -5.7, 0, 0], [-0.3, 0, 0, -0.15, 0, 0], [-0.1, 0, 0], [0.9, 1.0, 0, 0.6], [0.8, 1.0, 0, 0.6], [0.95, 0.05, 1.0, -0.1], [0.6, 0.05, 0.9, -0.2], 0],
    [1, [0, 0, 0, -6.283, 0, 0], [-0.12, 0, 0, 0, 0, 0], [-0.15, 0, 0], [0.7, 1.3, 0, 0.4], [0.8, 1.3, 0, 0.45], [0.5, 0.05, 0.6, 0.1], [0.25, 0.05, 0.6, 0.05], 0],
  ]),
  // Dash through the air: the body lays out flat along its path, then gathers for the landing
  dash: clip([
    [0, [0, 0, 0, -0.2, 0, 0], [-0.3, 0, 0, -0.1, 0, 0], [0.2, 0, 0], [0.6, 0.2, 0, 1.2], [0.6, 0.2, 0, 1.2], [1.1, 0, 1.4, -0.4], [0.7, 0, 1.3, -0.5], 0],
    [0.28, [0, 0.05, 0, -1.2, 0, 0.1], [0.1, 0, 0, 0.12, 0, 0], [0.75, 0, 0], [2.7, 0.2, 0, 0.12], [-0.5, 0.3, 0, 0.3], [-0.12, 0.04, 0.12, -0.8], [0.2, 0.06, 0.5, -0.8], 0],
    [0.65, [0, 0.05, 0, -1.05, 0, 0.06], [0.05, 0, 0, 0.1, 0, 0], [0.65, 0, 0], [2.4, 0.3, 0, 0.2], [-0.4, 0.4, 0, 0.35], [-0.05, 0.05, 0.2, -0.75], [0.3, 0.06, 0.65, -0.75], 0],
    [1, [0, 0, 0, -0.25, 0, 0], [-0.3, 0, 0, -0.1, 0, 0], [0.1, 0, 0], [0.9, 0.7, 0, 0.6], [0.5, 0.7, 0, 0.6], [0.95, 0.04, 0.9, 0], [0.25, 0.04, 0.8, -0.2], 0],
  ]),
  // Plunge: both hands high over the head, then the blade goes down first and the body follows it
  plunge: clip([
    [0, [0, 0, 0, 0.12, 0, 0], [0.2, 0, 0, 0.15, 0, 0], [-0.2, 0, 0], [2.8, 0.15, 0, 0.8], [2.8, 0.15, 0, 0.8], [0.7, 0.1, 1.5, -0.5], [0.2, 0.1, 1.6, -0.6], 0],
    [0.4, [0, 0, 0, -0.35, 0, 0], [-0.45, 0, 0, -0.25, 0, 0], [-0.2, 0, 0], [1.3, 0.05, 0, 0.35], [1.35, 0.05, 0, 0.3], [1.3, 0.12, 1.9, -0.4], [0.5, 0.1, 1.75, -0.6], 0],
    [1, [0, 0, 0, -0.4, 0, 0], [-0.5, 0, 0, -0.3, 0, 0], [-0.2, 0, 0], [1.05, 0.05, 0, 0.25], [1.1, 0.05, 0, 0.2], [1.35, 0.12, 1.9, -0.3], [0.55, 0.1, 1.7, -0.5], 0],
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
  // Wall slam: back and arms flung against the stone, head snapped back, then the knees give and it slides down before pushing off
  pinned: clip([
    [0, [0, -0.02, 0.1, 0.05, 0, 0], [0.25, 0, 0, 0.25, 0, 0], [0.45, 0, 0], [0.3, 1.4, 0, 0.25], [0.45, 1.5, 0, 0.3], [0.1, 0.2, 0.2, 0], [-0.05, 0.2, 0.2, 0], 1],
    [0.3, [0, -0.1, 0.12, 0.06, 0, 0], [0.12, 0, 0, 0.12, 0, 0], [0.15, 0, 0.15], [0.2, 1.1, 0, 0.35], [0.25, 1.2, 0, 0.4], [0.3, 0.2, 0.6, 0], [0.1, 0.2, 0.5, 0], 1],
    [0.65, [0, -0.36, 0.1, 0.05, 0, 0], [-0.1, 0, 0, -0.15, 0, 0], [-0.45, 0, 0.2], [0.15, 0.5, 0, 0.5], [0.2, 0.55, 0, 0.5], [0.9, 0.18, 1.5, 0], [0.6, 0.18, 1.2, 0], 1],
    [1, [0, -0.08, 0, 0, 0, 0], [-0.14, 0, 0, -0.06, 0, 0], O, [0.4, 0.3, 0, 1.0], [0.4, 0.3, 0, 1.0], [0.3, 0.08, 0.5, 0], [0.1, 0.08, 0.5, 0], 1],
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
  // Front kick: knee up to the chest, the heel driven out as the trunk leans away, then down again. The fists stay up
  boot: clip([
    [0, [0, -0.07, 0, 0, 0, 0], [-0.12, 0, 0, -0.05, 0, 0], O, [0.6, 0.35, 0, 1.6], [0.5, 0.35, 0, 1.6], [0.3, 0.05, 0.45, 0], [-0.05, 0.05, 0.4, 0], 0.8],
    [0.2, [0, -0.05, 0.03, 0.08, 0.15, 0], [0.04, 0.05, 0, 0.04, 0.05, 0], [-0.08, -0.1, 0], [0.8, 0.45, 0, 1.7], [0.45, 0.5, 0, 1.6], [0.04, 0.06, 0.22, 0], [1.4, 0.08, 1.8, -0.2], 0],
    [0.42, [0, -0.06, -0.1, 0.06, 0.3, 0], [0.17, 0.08, 0, 0.13, 0.08, 0], [-0.24, -0.18, 0], [0.9, 0.6, 0, 1.4], [-0.15, 0.6, 0, 1.1], [-0.14, 0.08, 0.18, 0], [1.5, 0.06, 0.1, 0.45], 0],
    [0.68, [0, -0.06, 0, 0.03, 0.12, 0], [0, 0.04, 0, 0, 0.04, 0], [-0.08, 0, 0], [0.75, 0.45, 0, 1.6], [0.35, 0.45, 0, 1.5], [0.02, 0.06, 0.25, 0], [1.0, 0.08, 1.6, -0.1], 0],
    [1, [0, -0.08, 0, 0, 0, 0], [-0.14, 0, 0, -0.06, 0, 0], O, [0.55, 0.35, 0, 1.5], [0.5, 0.35, 0, 1.5], [0.3, 0.08, 0.5, 0], [0.1, 0.08, 0.5, 0], 1],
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
  low: cut([0.12, -0.24, -0.37], [-0.5, -0.66, -0.56], [-0.36, -0.08, -0.12, 0, -0.14, 0]),
  thrust: cut([0.06, 0.04, -0.39], [-0.08, 0.93, -0.36], [-0.1, -0.14, -0.04, -0.06, -0.09, 0], 1),
}
export function hold(c: Cut, out: Pose, w: number, power = 1) {
  if (w < 0.002) return
  for (let i = 0; i < 3; i++) { out[HAND + i] = mix(out[HAND + i], c.fist[i], out[GRIP] > 0.02 ? w : 1); out[BLADE + i] = mix(out[BLADE + i], c.blade[i], out[GRIP] > 0.02 ? w : 1) }
  out[GRIP] = Math.max(out[GRIP], w); out[TWO] = mix(out[TWO], c.two, w)
  out[SPINE] = mix(out[SPINE], c.body[0] * power, w); out[SPINE + 1] = mix(out[SPINE + 1], c.body[1] * power, w)
  out[CHEST] = mix(out[CHEST], c.body[2] * power, w); out[CHEST + 1] = mix(out[CHEST + 1], c.body[3] * power, w)
  out[HIP + 1] = mix(out[HIP + 1], Math.min(out[HIP + 1], c.body[4] * power), w); out[HIP + 2] += c.body[5] * power * w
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

// What people do when they are not fighting. Loops written as functions of time; `seed` gives each person their own pace and place in it.
type Loop = (t: number, seed: number, p: Pose) => void
const arm = (p: Pose, r: boolean, flex: number, out: number, bend: number, turn = 0) => { const a = r ? ARM_R : ARM_L; p[a] = flex; p[a + 1] = out; p[a + 2] = turn; p[a + 3] = bend }
const rate = (s: number) => 1 + 0.14 * Math.sin(s * 7.31)
// which turn of a piece of work a person is on, and how far into it
export const turnOf = (t: number, s: number, period: number) => (t * rate(s)) / period + s * 0.618
const breathe = (t: number, s: number, p: Pose) => { const b = Math.sin(t * 1.9 * rate(s) + s); p[CHEST] += b * 0.025; p[HEAD] -= b * 0.015; p[ARM_L + 1] += b * 0.012; p[ARM_R + 1] += b * 0.012 }
// 0 → 1 → 0 between a and d, up by b and down from c
const bell = (u: number, a: number, b: number, c: number, d: number) => span(a, b, u) * (1 - span(c, d, u))
// Standing by: breath, the weight going from one leg to the other, the head finding things to look at, the arms easing
const wait: Loop = (t, s, p) => {
  breathe(t, s, p)
  const w = Math.sin(t * 0.7 * rate(s) + s * 2), side = Math.tanh(w * 2.5)
  p[HIP] += side * 0.05; p[HIP + 1] -= 0.012; p[ROT + 2] += side * 0.035; p[SPINE + 2] -= side * 0.05
  p[HEAD + 1] += Math.sin(t * 0.9 + s) * Math.sin(t * 0.31 + s * 3) * 0.6; p[HEAD] += Math.sin(t * 0.47 + s) * 0.06; p[SPINE + 1] += Math.sin(t * 0.43 + s) * 0.12
  const a = Math.sin(t * 0.7 * rate(s) + s * 2 + 1)
  p[ARM_L] += a * 0.12; p[ARM_R] -= a * 0.1; p[ARM_L + 3] += Math.max(0, a) * 0.2; p[ARM_R + 3] += Math.max(0, -a) * 0.2
}
// Work with a pause in it: every `every`th turn the person stops to straighten up and look. Both clips start and end alike.
const work = (period: number, every: number, main: Clip, rest: Clip, extra?: (u: number, t: number, s: number, p: Pose, resting: boolean) => void): Loop => (t, s, p) => {
  const x = turnOf(t, s, period), n = Math.floor(x), u = x - n, resting = n % every === every - 1
  ;(resting ? rest : main)(u + Math.sin(u * Math.PI * 2) * 0.025 * Math.sin(n * 5.3 + s), p) // no two turns quite alike
  extra?.(u, t, s, p, resting)
  breathe(t, s, p)
}
const cycle = (period: number, c: Clip, extra?: (u: number, t: number, s: number, p: Pose) => void): Loop => (t, s, p) => {
  const x = turnOf(t, s, period)
  c(x - Math.floor(x), p)
  extra?.(x - Math.floor(x), t, s, p)
  breathe(t, s, p)
}

// Two hands on the long pestle: the arms take it up slowly, then the hips drop and the back drives it down into the mortar
const UPRIGHT = [0.05, 1, -0.08, 1, 1]
const POUND_REST = [0, -0.04, 0, 0, 0, 0]
const PESTLE = (t: number, hips: number[], trunk: number[], head: number, y: number, z: number): Row => [t, hips, trunk, [head, 0, 0], [0, 0.15, 0, 0.4, 0.07, -0.08], [0, 0.15, 0, 0.4, 0.07, 0.1], O, O, 1, [0.03, y, z, ...UPRIGHT]]
const pound = clip([
  PESTLE(0, [0, -0.07, 0.02, 0, 0, 0], [-0.26, 0, 0, -0.12, 0, 0], -0.12, -0.17, -0.37),
  PESTLE(0.2, [0, -0.02, 0, 0, 0.04, 0], [-0.12, 0.05, 0, -0.04, 0.03, 0], -0.2, -0.02, -0.36),
  PESTLE(0.52, [0, 0.008, -0.03, 0, 0.06, 0], [0.08, 0.1, 0, 0.1, 0.08, 0], -0.02, 0.27, -0.25),
  PESTLE(0.64, [0, -0.03, -0.01, 0, 0.02, 0], [0.04, 0.04, 0, 0.06, 0.04, 0], -0.1, 0.3, -0.24), // the hips go first
  PESTLE(0.77, [0, -0.14, 0.07, -0.04, -0.04, 0], [-0.42, -0.05, 0, -0.22, -0.04, 0], -0.2, -0.26, -0.38),
  PESTLE(0.85, [0, -0.11, 0.05, -0.02, -0.02, 0], [-0.34, -0.02, 0, -0.17, -0.02, 0], -0.1, -0.2, -0.38),
  PESTLE(1, [0, -0.07, 0.02, 0, 0, 0], [-0.26, 0, 0, -0.12, 0, 0], -0.12, -0.17, -0.37),
])
// ...and every so often one hand leaves the pestle to wipe the brow
const poundRest = clip([
  PESTLE(0, [0, -0.07, 0.02, 0, 0, 0], [-0.26, 0, 0, -0.12, 0, 0], -0.12, -0.17, -0.37),
  [0.3, POUND_REST, [0.08, -0.1, 0, 0.06, -0.08, 0], [0.12, 0.3, 0.08], [0.45, 0.18, 0.2, 0.75, 0.07, -0.08], [1.75, 0.45, 0.9, 2.2, 0.07, 0.1], O, O, 1, [0.03, -0.17, -0.37, 0.05, 1, -0.08, 0, 0]],
  [0.62, POUND_REST, [0.1, 0.12, 0, 0.06, 0.1, 0], [0.16, -0.35, -0.05], [0.45, 0.18, 0.2, 0.75, 0.07, -0.08], [1.85, 0.2, 1.1, 2.3, 0.07, 0.1], O, O, 1, [0.03, -0.17, -0.37, 0.05, 1, -0.08, 0, 0]],
  PESTLE(1, [0, -0.07, 0.02, 0, 0, 0], [-0.26, 0, 0, -0.12, 0, 0], -0.12, -0.17, -0.37),
])

// Gather: hips back and down, the back folds, two tugs at the plant, up, a look at what came away, into the basket on the hip
const PICK = (t: number, hips: number[], trunk: number[], head: number[], l: number[], r: number[]): Row => [t, hips, trunk, head, [...l, 0.05, -0.1], [...r, 0.05, 0.12], O, O, 1]
const gather = clip([
  PICK(0, [0, -0.04, 0, 0, 0, 0], [-0.14, 0, 0, -0.08, 0, 0], [-0.3, -0.1, 0], [0.35, 0.3, 1.5, 0.3], [0.2, 0.14, 0.4, 0]),
  PICK(0.16, [0, -0.24, 0.16, -0.08, 0, 0], [-0.4, 0, 0, -0.18, 0, 0], [-0.1, -0.1, 0], [0.6, 0.3, 0.9, 0.3], [0.7, 0.1, 0.3, 0]),
  PICK(0.3, [0.02, -0.44, 0.24, -0.25, -0.05, 0], [-0.75, -0.05, 0, -0.38, 0, 0], [0.45, 0, 0], [0.95, 0.2, 0.9, 0.6], [1.45, 0.05, 0.2, 0.05]),
  PICK(0.4, [0.02, -0.45, 0.24, -0.25, -0.05, 0], [-0.7, -0.05, 0, -0.34, 0, 0], [0.4, 0.05, 0], [0.95, 0.2, 0.9, 0.6], [1.15, 0.12, 0.9, 0.2]),
  PICK(0.5, [-0.02, -0.46, 0.25, -0.26, 0.06, 0], [-0.76, 0.1, 0, -0.38, 0.05, 0], [0.45, -0.15, 0], [0.95, 0.2, 0.9, 0.6], [1.5, -0.05, 0.2, 0.05]),
  PICK(0.58, [-0.02, -0.4, 0.22, -0.22, 0.04, 0], [-0.62, 0.05, 0, -0.3, 0, 0], [0.3, -0.1, 0], [0.9, 0.2, 0.9, 0.6], [1.0, 0.12, 1.1, 0.3]),
  PICK(0.73, [0, -0.02, 0, 0, -0.08, 0], [0.02, -0.08, 0, 0.04, -0.05, 0], [-0.42, -0.2, 0.12], [0.55, 0.25, 1.5, 0.5], [0.8, 0.14, 1.85, 0.5]),
  PICK(0.86, [0, -0.3, 0.16, -0.1, 0.22, 0], [-0.5, 0.3, 0, -0.24, 0.2, 0], [0.1, 0.25, 0], [0.3, 0.35, 1.6, 0.2], [0.85, -0.25, 0.6, 0.25]), // and down into it
  PICK(1, [0, -0.04, 0, 0, 0, 0], [-0.14, 0, 0, -0.08, 0, 0], [-0.3, -0.1, 0], [0.35, 0.3, 1.5, 0.3], [0.2, 0.14, 0.4, 0]),
])
const gatherRest = clip([
  PICK(0, [0, -0.04, 0, 0, 0, 0], [-0.14, 0, 0, -0.08, 0, 0], [-0.3, -0.1, 0], [0.35, 0.3, 1.5, 0.3], [0.2, 0.14, 0.4, 0]),
  PICK(0.3, [0.05, -0.01, -0.03, 0, 0, -0.06], [0.2, 0, 0.05, 0.14, 0, 0], [0.25, 0.4, 0], [-0.35, 0.55, 1.9, 0.9], [-0.35, 0.55, 1.9, 0.9]), // hands to the small of the back
  PICK(0.7, [-0.04, -0.01, -0.02, 0, 0, 0.05], [0.14, 0, -0.04, 0.1, 0, 0], [0.15, -0.5, 0], [-0.35, 0.55, 1.9, 0.9], [-0.35, 0.55, 1.9, 0.9]),
  PICK(1, [0, -0.04, 0, 0, 0, 0], [-0.14, 0, 0, -0.08, 0, 0], [-0.3, -0.1, 0], [0.35, 0.3, 1.5, 0.3], [0.2, 0.14, 0.4, 0]),
])

// Sweep: a long pull across with the hips leading, the broom lifted back, the next one a little further on
const BROOM = (t: number, x: number, y: number, z: number, sx: number, twist: number, dip: number, head: number): Row =>
  [t, [sx * 1.8, -0.06 - dip * 0.04, 0.03, 0, twist * 0.65, 0], [-0.22 - dip * 0.22, twist * 0.55, 0, -0.1 - dip * 0.08, twist * 0.45, 0], [head, -twist * 0.45, 0], [0, 0.2, 0, 0.5, 0.06, -0.12], [0, 0.2, 0, 0.5, 0.06, 0.16], O, O, 1, [x, y, z, -0.25, 0.82, 0.5, 1, 1]]
const sweep = clip([
  BROOM(0, 0.34, -0.22, -0.38, 0.07, -0.55, 0.6, -0.2),
  BROOM(0.28, 0.1, -0.34, -0.42, 0.0, 0.0, 1, -0.22),
  BROOM(0.52, -0.16, -0.3, -0.3, -0.08, 0.55, 0.6, -0.18),
  BROOM(0.72, 0.02, -0.16, -0.36, -0.02, 0.12, 0, -0.05),
  BROOM(1, 0.34, -0.22, -0.38, 0.07, -0.55, 0.6, -0.2),
])
const sweepRest = clip([
  BROOM(0, 0.34, -0.22, -0.38, 0.07, -0.55, 0.6, -0.2),
  [0.3, [-0.07, -0.02, -0.02, 0, 0.1, 0.06], [0.06, 0.1, -0.05, 0.05, 0.1, 0], [0.12, 0.45, 0.06], [0, 0.2, 0, 0.5, 0.06, -0.12], [0, 0.2, 0, 0.5, 0.06, 0.16], O, O, 1, [0.08, -0.08, -0.34, 0.02, 1, 0.06, 1, 1]], // leaning on the handle
  [0.7, [-0.07, -0.02, -0.02, 0, -0.06, 0.05], [0.08, -0.08, -0.04, 0.05, -0.1, 0], [0.1, -0.45, 0], [0, 0.2, 0, 0.5, 0.06, -0.12], [0, 0.2, 0, 0.5, 0.06, 0.16], O, O, 1, [0.08, -0.08, -0.34, 0.02, 1, 0.06, 1, 1]],
  BROOM(1, 0.34, -0.22, -0.38, 0.07, -0.55, 0.6, -0.2),
])

// Seats. The hips come down behind the planted feet, so the legs fold themselves and nothing has to float.
const GROUND = -0.77, BACK = 0.36
const SEAT = (t: number, lean: number, twist: number, chest: number, head: number[], l: number[], r: number[], sx = 0): Row =>
  [t, [sx, GROUND, BACK, 0.1, 0, 0], [lean, twist, 0, chest, twist * 0.6, 0], head, [l[0], l[1], l[2], l[3], 0.13, 0.04], [r[0], r[1], r[2], r[3], 0.13, -0.04], O, O, 1]
// Sit: elbows on knees, then back on the hands looking at the sky, then forward talking with one hand
const KNEES = [0.95, 0.12, 0.25, 0.75], PROP = [-0.85, 0.32, -0.3, 0.12]
const sit = clip([
  SEAT(0, -0.3, 0, -0.14, [0.3, 0, 0], KNEES, KNEES),
  SEAT(0.2, -0.32, 0.1, -0.14, [0.34, 0.45, 0], KNEES, KNEES),
  SEAT(0.34, 0.26, 0, 0.08, [0.1, 0.1, 0.08], PROP, PROP),
  SEAT(0.52, 0.3, -0.06, 0.1, [0.25, -0.35, 0.05], PROP, PROP),
  SEAT(0.66, -0.26, 0.16, -0.12, [0.2, -0.3, 0], KNEES, [1.45, 0.3, -0.1, 0.9]),
  SEAT(0.76, -0.3, -0.05, -0.12, [0.3, -0.45, 0], KNEES, [1.0, 0.4, -0.2, 1.1]),
  SEAT(0.86, -0.28, 0.08, -0.14, [0.24, -0.2, 0], KNEES, [1.35, 0.25, 0, 0.95]),
  SEAT(1, -0.3, 0, -0.14, [0.3, 0, 0], KNEES, KNEES),
])
// Weave: both hands up at the loom. The shuttle is passed across (one arm reaches in, the other opens), beaten down, and passed back.
const LAP = [0.45, 0.06, 0.55, 1.15], IN = [1.3, -0.04, 0.45, 0.55], WIDE = [1.2, 0.55, 0, 0.45], BEAT = [0.85, 0.2, 0.3, 1.35]
const weave = clip([
  SEAT(0, -0.3, 0.14, -0.14, [-0.2, 0.3, 0], WIDE, IN),
  SEAT(0.14, -0.28, 0, -0.14, [-0.24, 0, 0], IN, IN),
  SEAT(0.27, -0.3, -0.14, -0.14, [-0.2, -0.3, 0], IN, WIDE),
  SEAT(0.39, -0.14, 0, -0.04, [-0.12, 0, 0], BEAT, BEAT),
  SEAT(0.5, -0.3, -0.14, -0.14, [-0.2, -0.3, 0], IN, WIDE),
  SEAT(0.64, -0.28, 0, -0.14, [-0.24, 0, 0], IN, IN),
  SEAT(0.77, -0.3, 0.14, -0.14, [-0.2, 0.3, 0], WIDE, IN),
  SEAT(0.89, -0.14, 0, -0.04, [-0.12, 0, 0], BEAT, BEAT),
  SEAT(1, -0.3, 0.14, -0.14, [-0.2, 0.3, 0], WIDE, IN),
])
const weaveRest = clip([
  SEAT(0, -0.3, 0, -0.16, [-0.34, 0, 0], LAP, LAP),
  SEAT(0.3, 0.02, 0, 0.04, [-0.1, 0, 0.14], [1.35, 0.14, 0.4, 0.95], [1.35, 0.14, 0.4, 0.95]), // holds the work up to judge it
  SEAT(0.62, 0.04, 0.1, 0.04, [-0.06, 0.1, -0.16], [1.3, 0.2, 0.4, 1.0], [1.4, 0.1, 0.4, 0.9]),
  SEAT(1, -0.3, 0, -0.16, [-0.34, 0, 0], LAP, LAP),
])
// Drum between the knees: the body nods with every stroke, hands come from high and stop on the skin
const HIGH = [1.3, 0.28, 0.1, 1.5], SKIN = [0.62, 0.16, 0.3, 0.75]
const DRUM = (t: number, l: number[], r: number[], nod: number, twist: number): Row => SEAT(t, -0.12 - nod * 0.2, twist, -0.06 - nod * 0.1, [-nod * 0.3, twist * 1.5, twist], l, r)
const drum = clip([
  DRUM(0, SKIN, HIGH, 1, -0.1), DRUM(0.13, HIGH, SKIN, 1, 0.1), DRUM(0.25, SKIN, HIGH, 0.7, -0.06), DRUM(0.36, SKIN, SKIN, 0.2, 0), DRUM(0.5, HIGH, HIGH, -0.5, 0),
  DRUM(0.62, SKIN, SKIN, 1.2, 0), DRUM(0.74, HIGH, SKIN, 0.6, 0.12), DRUM(0.85, SKIN, HIGH, 0.6, -0.12), DRUM(1, SKIN, HIGH, 1, -0.1),
])
// Fisher: the pole held low over the water; a nibble, the strike back with the whole trunk, then settle again
const POLE = (t: number, lean: number, head: number[], y: number, z: number, up: number, twist = 0): Row =>
  [t, [0, GROUND, BACK, 0.08, 0, 0], [lean, twist, 0, lean * 0.45, twist, 0], head, [0.5, 0.2, 0, 0.9, 0.1, 0.1], [0.5, 0.2, 0, 0.9, 0.1, -0.1], O, O, 1, [0.1, y, z, -0.12, up, -1, 1, 1]]
const fish = clip([
  POLE(0, -0.18, [0.02, 0, 0], -0.2, -0.47, 0.4),
  POLE(0.28, -0.22, [0.04, 0.5, 0], -0.22, -0.47, 0.35),
  POLE(0.5, -0.18, [0.02, -0.4, 0], -0.2, -0.47, 0.4),
  POLE(0.6, -0.34, [-0.18, 0, 0], -0.24, -0.5, 0.2), // something takes it
  POLE(0.68, 0.2, [0.1, 0, 0], 0.06, -0.38, 1.1),
  POLE(0.8, 0.1, [-0.05, -0.1, 0.1], 0.0, -0.4, 0.95, 0.08),
  POLE(1, -0.18, [0.02, 0, 0], -0.2, -0.47, 0.4),
])
// Squat: weight over the heels, forearms on the knees, rocking from one foot to the other
const SQUAT = (t: number, sx: number, lean: number, head: number[], l: number[], r: number[], y = -0.52): Row =>
  [t, [sx, y, 0.2, -0.16, sx * -1.2, sx * -0.8], [lean, sx * -1.4, 0, lean * 0.55, sx * -1, 0], head, [l[0], l[1], l[2], l[3], 0.09, 0.02], [r[0], r[1], r[2], r[3], 0.09, -0.02], O, O, 1]
const REST_ARM = [1.2, 0.12, 0.35, 0.55]
const squat = clip([
  SQUAT(0, 0, -0.38, [0.42, 0, 0], REST_ARM, REST_ARM),
  SQUAT(0.24, 0.07, -0.34, [0.45, 0.55, 0.05], REST_ARM, REST_ARM),
  SQUAT(0.42, 0.06, -0.55, [0.1, 0.2, 0], REST_ARM, [1.5, -0.05, 0, 0.2], -0.55), // picks at something
  SQUAT(0.56, 0.02, -0.45, [0.2, 0.05, 0], REST_ARM, [1.3, 0, 0.6, 1.1], -0.54),
  SQUAT(0.76, -0.07, -0.34, [0.45, -0.55, -0.05], REST_ARM, REST_ARM),
  SQUAT(1, 0, -0.38, [0.42, 0, 0], REST_ARM, REST_ARM),
])
// Sharpen: a blade held at both ends, pushed out over the whetstone with the whole trunk and drawn back; now and then it is tried by eye
const NEAR = [0.55, 0.05, 0.2, 1.3], FAR = [1.25, 0.05, 0.15, 0.3]
// `z`: both fists on the blade there, the left one along it from the right
const EDGE = (t: number, lean: number, twist: number, head: number[], l: number[], r: number[], at?: number[]): Row => {
  const row: Row = [t, [0, -0.46, 0.2, -0.14, twist * 0.4, 0], [lean, twist, 0, lean * 0.55, twist * 0.7, 0], head, [l[0], l[1], l[2], l[3], 0.09, 0.08], [r[0], r[1], r[2], r[3], 0.09, -0.08], O, O, 1]
  if (at) row[9] = [0.1, at[0], at[1], -1, 0, 0, 1, 1]
  return row
}
const sharpen = clip([
  EDGE(0, -0.22, -0.06, [-0.2, 0, 0], NEAR, NEAR, [-0.07, -0.45]),
  EDGE(0.45, -0.62, 0.06, [-0.05, 0, 0], FAR, FAR, [0.3, -0.45]),
  EDGE(0.62, -0.56, 0.04, [-0.05, 0, 0], FAR, FAR, [0.27, -0.44]),
  EDGE(1, -0.22, -0.06, [-0.2, 0, 0], NEAR, NEAR, [-0.07, -0.45]),
])
const sharpenRest = clip([
  EDGE(0, -0.18, -0.06, [-0.2, 0, 0], NEAR, NEAR),
  EDGE(0.28, -0.1, -0.1, [0.05, -0.2, 0.2], [1.25, 0.2, 0.5, 1.3], [1.25, 0.25, 0.3, 1.3]),
  EDGE(0.7, -0.12, 0.05, [0.05, 0.1, -0.2], [1.3, 0.2, 0.5, 1.3], [1.2, 0.25, 0.3, 1.3]),
  EDGE(1, -0.18, -0.06, [-0.2, 0, 0], NEAR, NEAR),
])
// Cower: folded down behind the arms, shaking; a look over the elbow and back under
const HIDE = (t: number, y: number, lean: number, head: number[], l: number[], r: number[]): Row =>
  [t, [0, y, 0.17, -0.2, 0.15, 0], [lean, 0.18, 0, lean * 0.55, 0.1, 0.06], head, [l[0], l[1], l[2], l[3], 0.05, -0.16], [r[0], r[1], r[2], r[3], 0.05, 0.1], O, O, 1]
const OVER_L = [2.3, 0.3, 0.6, 2.25], OVER_R = [2.05, 0.34, 0.55, 2.3]
const cower = clip([
  HIDE(0, -0.5, -0.55, [-0.45, 0, 0], OVER_L, OVER_R),
  HIDE(0.45, -0.53, -0.62, [-0.5, 0.1, 0], OVER_L, OVER_R),
  HIDE(0.62, -0.45, -0.38, [0.25, -0.55, -0.15], [1.5, 0.4, 0.5, 1.9], OVER_R),
  HIDE(0.74, -0.45, -0.36, [0.3, -0.45, -0.1], [1.45, 0.45, 0.5, 1.8], OVER_R),
  HIDE(0.84, -0.57, -0.7, [-0.55, 0.2, 0.1], OVER_L, OVER_R),
  HIDE(1, -0.5, -0.55, [-0.45, 0, 0], OVER_L, OVER_R),
])
// Lean: all the weight on one leg, the other foot eased forward, arms folded, watching; after a while the other side
const FOLD_L = [0.38, 0.05, 1.45, 1.75], FOLD_R = [0.55, 0.02, 1.4, 1.7]
const LEAN = (t: number, side: number, head: number[]): Row =>
  [t, [-0.085 * side, -0.035, 0, 0, 0.12 * side, -0.09 * side], [0.03, -0.05 * side, 0.1 * side, 0.02, -0.03 * side, 0.03 * side], head, [...FOLD_L, 0.02, side > 0 ? -0.03 : 0.17], [...FOLD_R, 0.02, side > 0 ? 0.17 : -0.03], O, O, 1]
const lean = clip([
  LEAN(0, 1, [0, 0, 0.06]), LEAN(0.18, 1, [0.04, 0.55, 0.05]), LEAN(0.34, 1, [0.02, 0.4, 0.05]), LEAN(0.46, 1, [-0.12, -0.2, 0.1]),
  LEAN(0.56, -1, [0, -0.1, -0.06]), LEAN(0.72, -1, [0.05, -0.6, -0.05]), LEAN(0.9, -1, [0.02, -0.3, -0.08]), LEAN(1, 1, [0, 0, 0.06]),
])

// Comfort a child: down to its height, a hand round the shoulder, the other stroking the hair, a slow rock
const HOLD_L = [1.15, 0.25, 0.75, 0.55]
const COMFORT = (t: number, sx: number, head: number[], r: number[], y = -0.46): Row =>
  [t, [sx, y, 0.14, -0.1, 0.08, 0], [-0.3, 0.08 + sx, 0, -0.16, 0.05, 0], head, [...HOLD_L, 0.04, -0.2], [r[0], r[1], r[2], r[3], 0.05, 0.14], O, O, 1]
const comfort = clip([
  COMFORT(0, 0.02, [0.02, 0.05, 0.16], [1.75, 0.02, 0.25, 0.75]),
  COMFORT(0.22, 0, [0.04, 0, 0.2], [1.3, 0.06, 0.3, 0.7]),
  COMFORT(0.42, -0.02, [0.02, -0.05, 0.16], [1.75, 0.02, 0.25, 0.75]),
  COMFORT(0.62, -0.03, [-0.14, 0, 0.05], [1.3, 0.06, 0.3, 0.7], -0.48),
  COMFORT(0.82, 0, [-0.2, 0.05, 0], [1.05, -0.05, 0.9, 1.2], -0.49),
  COMFORT(1, 0.02, [0.02, 0.05, 0.16], [1.75, 0.02, 0.25, 0.75]),
])

// who has nothing but sitting to do still looks about, shifts and breathes where it can be seen
const stir = (t: number, s: number, p: Pose) => {
  p[HEAD + 1] += Math.sin(t * 1.1 + s) * Math.sin(t * 0.37 + s * 2) * 0.7; p[SPINE + 2] += Math.sin(t * 0.8 + s) * 0.08
  p[CHEST] += Math.sin(t * 2.1 + s) * 0.05; p[SPINE + 1] += Math.sin(t * 0.53 + s * 3) * 0.14
}

export const ACTS: Record<string, Loop> = {
  pound: work(1.45, 6, pound, poundRest),
  gather: work(4.6, 4, gather, gatherRest),
  sweep: work(1.7, 6, sweep, sweepRest),
  weave: work(4.2, 4, weave, weaveRest),
  sit: cycle(19, sit, (_, t, s, p) => stir(t, s, p)),
  drum: cycle(2.3, drum),
  fish: cycle(9, fish, (u, t, s, p) => { stir(t, s, p); p[HAND + 1] += Math.sin(t * 2.2 + s) * 0.008 + bell(u, 0.55, 0.57, 0.62, 0.64) * Math.sin(t * 24) * 0.02 }),
  squat: cycle(9.5, squat),
  sharpen: work(1.5, 6, sharpen, sharpenRest),
  cower: cycle(3.6, cower, (_, t, s, p) => { const j = Math.sin(t * 21 + s) * 0.025; p[CHEST + 2] += j; p[HEAD + 2] -= j; p[ARM_L] += j; p[ARM_R] -= j }),
  lean: cycle(17, lean),
  comfort: cycle(5.2, comfort),

  // ---- the rest only add to the walk or stand beneath them, so they also work on the move
  // A load held against the belly: the back leans against it; now and then it is hitched up with a dip of the knees
  carry: (t, s, p) => {
    const x = turnOf(t, s, 4.7), u = x - Math.floor(x), hitch = bell(u, 0.02, 0.1, 0.11, 0.22)
    arm(p, false, 0.1 + hitch * 0.25, 0.1, 1.45 - hitch * 0.1, 0.45); arm(p, true, 0.16 + hitch * 0.27, 0.1, 1.4 - hitch * 0.1, 0.45)
    p[SPINE] += 0.11 + hitch * 0.07; p[CHEST] += 0.04; p[HEAD] -= 0.07; p[HIP + 1] -= bell(u, 0, 0.05, 0.07, 0.16) * 0.035; p[SPINE + 2] += Math.sin(t * 1.3 + s) * 0.018
  },
  // Three big waves from the elbow with the weight going over to that side, the arm half lowered, again
  wave: (t, s, p) => {
    const x = turnOf(t, s, 2.9), u = x - Math.floor(x), up = 1 - 0.62 * bell(u, 0.68, 0.8, 0.86, 0.99), swing = Math.sin(u * Math.PI * 2 * 4.3) * (1 - span(0.6, 0.72, u))
    arm(p, true, mix(0.9, 1.45, up), mix(0.4, 1.25, up) + swing * 0.14, mix(1.5, 1.35, up) - swing * 0.6, mix(0, -0.15, up))
    p[SPINE + 2] += 0.09 * up + swing * 0.03; p[HEAD + 2] += 0.12 * up; p[HEAD] += 0.08 * up; p[CHEST] += 0.07 * up; p[HIP] += 0.03 * up
  },
  // Areíto: knees and hips on the beat, both arms swept to one side and the other, then raised to the sky and bowed to the earth
  dance: (t, s, p) => {
    const b = (t * 1.9 + s * 0.11) * Math.PI, step = Math.abs(Math.sin(b)), x = (t * 1.9 + s * 0.11) / 8, u = x - Math.floor(x), sway = Math.sin(b)
    const sky = bell(u, 0.5, 0.58, 0.68, 0.75), bow = bell(u, 0.75, 0.82, 0.9, 0.98), side = Math.sin(b / 2) * (1 - Math.max(sky, bow))
    p[HIP + 1] += -0.13 + step * 0.11 + sky * 0.04 - bow * 0.12; p[HIP] += sway * 0.075; p[ROT + 1] += side * 0.4; p[ROT + 2] += sway * 0.09
    p[SPINE] += sky * 0.2 - bow * 0.5 - step * 0.06; p[CHEST] += sky * 0.12 - bow * 0.22; p[SPINE + 2] -= sway * 0.13 + side * 0.12; p[SPINE + 1] -= side * 0.3; p[HEAD] += sky * 0.35 - bow * 0.15; p[HEAD + 2] += sway * 0.1; p[HEAD + 1] += side * 0.25
    const a = mix(mix(1.35, 2.85, sky), 0.55, bow), wide = mix(mix(0.45, 0.5, sky), 0.75, bow), bend = mix(mix(0.75, 0.3, sky), 0.45, bow) + (1 - step) * 0.45
    arm(p, false, a - side * 0.95, wide - side * 0.35, bend); arm(p, true, a + side * 0.95, wide + side * 0.35, bend)
  },
  // Cheer: fists pumping, up on straight legs and down into the knees
  cheer: (t, s, p) => {
    const b = t * 7.6 * rate(s) + s, k = 0.5 + 0.5 * Math.sin(b), late = 0.5 + 0.5 * Math.sin(b - 0.7)
    p[HIP + 1] += -0.13 + k * 0.14; p[SPINE] += -0.08 + late * 0.16; p[CHEST] += late * 0.1; p[HEAD] += late * 0.22; p[ROT + 1] += Math.sin(b * 0.27) * 0.22
    arm(p, false, 1.9 + k * 0.85, 0.42 + k * 0.2, 1.5 - k * 1.25); arm(p, true, 1.9 + late * 0.85, 0.42 + late * 0.2, 1.5 - late * 1.25)
  },
  // Point: the hips turn first, the arm follows and jabs twice, then a glance back at whoever is being shown
  point: (t, s, p) => {
    const x = turnOf(t, s, 4.2), u = x - Math.floor(x), lift = bell(u, 0.02, 0.2, 0.8, 0.97), jab = bell(u, 0.24, 0.3, 0.32, 0.38) + bell(u, 0.4, 0.46, 0.48, 0.54), back = bell(u, 0.55, 0.64, 0.72, 0.8), turn = bell(u, 0, 0.14, 0.82, 1)
    p[ROT + 1] -= turn * 0.14; p[SPINE + 1] -= turn * 0.14; p[CHEST + 1] -= turn * 0.08; p[SPINE] -= jab * 0.07; p[HIP + 2] -= jab * 0.02
    arm(p, true, mix(0.1, 1.55 + jab * 0.14, lift), mix(0.14, 0.22, lift), mix(0.35, 0.1 + (1 - jab) * 0.14, lift))
    arm(p, false, -0.15, 0.55, 1.55, 0.7); p[HEAD + 1] += back * 0.85 + lift * 0.05; p[HEAD] += jab * -0.06 + 0.06 * lift
  },
  // Listen: a hand to the chin, the other arm under it, head on one side, nodding
  listen: (t, s, p) => {
    const nod = Math.pow(Math.max(0, Math.sin(t * 2.6 + s)), 2) * Math.max(0, Math.sin(t * 0.7 + s * 3))
    arm(p, false, 0.32, 0.02, 1.55, 1.35); arm(p, true, 0.72, 0.02, 2.35, 0.72); wait(t, s, p)
    p[HEAD] += -0.05 - nod * 0.22; p[HEAD + 2] += 0.14 * Math.sin(t * 0.33 + s); p[SPINE] -= 0.04; p[HIP] += Math.sin(t * 0.27 + s) * 0.04; p[ROT + 2] += Math.sin(t * 0.27 + s) * 0.03
  },
  // Greet: hand to the chest, a small bow with the hips going back, up, and the hand opened toward you
  greet: (t, s, p) => {
    const x = turnOf(t, s, 3.8), u = x - Math.floor(x), chest = bell(u, 0.02, 0.18, 0.66, 0.8), bow = bell(u, 0.18, 0.4, 0.52, 0.7), open = bell(u, 0.68, 0.8, 0.86, 0.98)
    p[HIP + 2] += bow * 0.11; p[HIP + 1] -= bow * 0.04; p[SPINE] -= bow * 0.42; p[CHEST] -= bow * 0.24; p[HEAD] -= bow * 0.34 - open * 0.08
    arm(p, true, mix(mix(0.1, 0.55, chest), 0.8, open), mix(mix(0.12, 0.06, chest), 0.3, open), mix(mix(0.3, 2.15, chest), 0.6, open), chest * 1.05 - open * 0.2)
    arm(p, false, 0.1 - bow * 0.15, 0.2 + bow * 0.18, 0.3)
  },
  // Laugh: head back and shoulders shaking, then doubled over with a slap on the thigh
  laugh: (t, s, p) => {
    const x = turnOf(t, s, 3.3), u = x - Math.floor(x), j = Math.abs(Math.sin(t * 10 + s)) * (1 - span(0.8, 0.95, u) * 0.8), over = bell(u, 0.42, 0.56, 0.72, 0.9), back = 1 - over, slap = bell(u, 0.56, 0.62, 0.63, 0.7)
    p[SPINE] += back * 0.16 - over * 0.5 - j * 0.09; p[CHEST] += back * 0.1 - over * 0.2 - j * 0.04; p[HEAD] += back * 0.34 - over * 0.1 - j * 0.1; p[HIP + 1] -= over * 0.1 + j * 0.018; p[HIP + 2] += over * 0.1
    arm(p, false, 0.45, 0.1, 1.85, 1.1); arm(p, true, mix(0.35, 0.95 - slap * 0.3, over), mix(0.5, 0.15, over), mix(1.5, 0.35 + (1 - slap) * 0.4, over), -0.2)
  },
  // Hand something over: brought to the chest, then both arms and the weight go forward; wait to have it taken; draw back
  give: (t, s, p) => {
    const x = turnOf(t, s, 3.4), u = x - Math.floor(x), hold = bell(u, 0, 0.14, 0.78, 0.95), out = bell(u, 0.26, 0.46, 0.68, 0.82)
    p[HIP + 2] -= out * 0.09; p[HIP + 1] -= out * 0.03; p[SPINE] -= out * 0.24 + hold * 0.02; p[CHEST] -= out * 0.1; p[HEAD] += -0.14 * hold + out * 0.24
    for (const r of [false, true]) arm(p, r, mix(mix(0.1, 0.45, hold), 1.45, out), mix(0.14, 0.03, hold), mix(mix(0.3, 1.75, hold), 0.4, out), 0.4 * hold)
  },

  talk: (t, s, p) => {
    const a = Math.sin(t * 2.3 + s), b = Math.sin(t * 1.7 + s * 2), beat = Math.max(0, Math.sin(t * 0.7 + s))
    arm(p, true, 0.75 + a * 0.28 * beat, 0.18, 1.25 + b * 0.35, -0.2 + a * 0.3); arm(p, false, 0.4 + b * 0.25 * beat, 0.16, 1.0 + a * 0.3, 0.1)
    p[HEAD] += Math.sin(t * 3.1 + s) * 0.05; p[HEAD + 1] += b * 0.12; p[SPINE + 1] += a * 0.05; p[HIP] += Math.sin(t * 0.5 + s) * 0.035
  },
  hail: (t, s, p) => { wait(t, s, p); const w = Math.sin(t * 5 + s); arm(p, true, 2.45, 0.45 + w * 0.2, 0.65 + w * 0.35); p[SPINE] -= 0.06; p[HEAD] += 0.08 },
  jar: (t, s, p) => { arm(p, true, 2.75, 0.24, 0.95); arm(p, false, 0.1, 0.24, 0.35); p[HEAD] += 0.02; p[SPINE + 2] += Math.sin(t * 1.4 + s) * 0.02 },
  kneel: (t, s, p) => { const a = Math.sin(t * 3 + s); p[HIP + 1] -= 0.4; p[SPINE] -= 0.5; p[CHEST] -= 0.2; p.set([1.55, 0.15, 2.0, 0.1], LEG_L); p.set([0.05, 0.1, 1.75, -0.6], LEG_R); p[PLANT] = 0; arm(p, true, 1.05 + a * 0.18, 0.02, 0.55 + a * 0.2); arm(p, false, 0.9 - a * 0.16, 0.05, 0.6); p[HEAD] -= 0.12 },
  hip: (t, s, p) => { wait(t, s, p); arm(p, true, -0.22, 0.62, 1.65, 0.75); p[SPINE + 2] += 0.05; p[ROT + 2] -= 0.06 },
  neck: (t, s, p) => { arm(p, true, 2.2, 0.55, 2.2, 0.1 + Math.sin(t * 2.4 + s) * 0.14); p[HEAD + 2] += 0.16; p[HEAD] -= 0.08 },
  // Stretch: up and back with both arms, over to one side and the other, then the arms fall and the shoulders roll
  stretch: (t, s, p) => {
    const x = turnOf(t, s, 7), u = x - Math.floor(x), up = bell(u, 0.02, 0.2, 0.68, 0.84), tip = bell(u, 0.24, 0.34, 0.38, 0.46) - bell(u, 0.46, 0.56, 0.6, 0.68), roll = bell(u, 0.84, 0.9, 0.92, 1)
    arm(p, false, mix(0.05, 3.0, up) - roll * 0.4, mix(0.14, 0.26, up) + roll * 0.35, mix(0.25, 0.12, up)); arm(p, true, mix(0.05, 2.9, up) - roll * 0.4, mix(0.14, 0.3, up) + roll * 0.35, mix(0.25, 0.18, up))
    p[SPINE] += 0.16 * up; p[CHEST] += 0.14 * up - roll * 0.08; p[HEAD] += 0.26 * up; p[SPINE + 2] += tip * 0.26; p[CHEST + 2] += tip * 0.14; p[HIP] -= tip * 0.07; p[HIP + 1] += 0.012 * up
  },
  // the hand goes up to the brow for a long look, and comes down again
  shade: (t, s, p) => {
    wait(t, s, p)
    const x = turnOf(t, s, 7), up = bell(x - Math.floor(x), 0.04, 0.14, 0.52, 0.64)
    arm(p, true, mix(0.05, 1.75, up), mix(0.14, 0.35, up), mix(0.3, 2.05, up), -0.1 * up); p[HEAD] += 0.05 * up
  },
  wait,
  // Knocked over and up again: bent a little, one hand then the other beating the sand off, shaking the head
  dust: (t, s, p) => {
    const a = Math.sin(t * 11 + s), side = Math.sin(t * 3.2 + s) > 0
    p[SPINE] -= 0.45; p[CHEST] -= 0.14; p[HEAD] -= 0.25; p[HEAD + 1] += Math.sin(t * 6) * 0.14
    arm(p, side, 0.55 + a * 0.45, 0.14, 0.45 + a * 0.3); arm(p, !side, 0.15, 0.4, 0.9)
  },
  scold: (t, s, p) => { const a = Math.max(0, Math.sin(t * 6 + s)); arm(p, true, 1.25 + a * 0.3, 0.12, 1.15 - a * 0.35); arm(p, false, -0.2, 0.6, 1.6, 0.7); p[SPINE] -= 0.12; p[HEAD] -= 0.05 },
}
// These leave the legs to the walk; the others are only for someone standing still
export const MOVING = new Set(['carry', 'wave', 'dance', 'cheer', 'point', 'listen', 'greet', 'laugh', 'give', 'talk', 'hail', 'jar', 'shade', 'scold', 'hip', 'neck', 'stretch', 'dust'])
export const IDLES = ['hip', 'neck', 'stretch', 'shade', 'listen'] as const

// Ways of walking and standing. step: strides a second; lift: how high the foot comes; wide: stance; lean / chest / head: carriage;
// swing / out / bend: the arms; bounce and sway: how the hips travel
export type Way = { step: number; lift: number; wide: number; lean: number; chest: number; head: number; swing: number; out: number; bend: number; bounce: number; sway: number }
const way = (o: Partial<Way>): Way => ({ step: 1, lift: 1, wide: 0, lean: 0, chest: 0, head: 0, swing: 1, out: 0, bend: 0, bounce: 0, sway: 1, ...o })
export const GAITS = {
  plain: way({}),
  proud: way({ step: 0.9, wide: 0.012, lean: 0.07, chest: 0.14, head: 0.09, swing: 1.2, out: 0.07 }),
  tired: way({ step: 0.86, lift: 0.55, lean: -0.17, chest: -0.1, head: -0.2, swing: 0.4, out: -0.02, sway: 1.5 }),
  light: way({ step: 1.12, lift: 1.5, wide: -0.02, chest: 0.04, head: 0.08, swing: 1.1, out: 0.12, bend: 0.2, bounce: 0.06 }),
  heavy: way({ step: 0.82, lift: 1.15, wide: 0.07, lean: -0.05, swing: 0.75, out: 0.24, bend: 0.18, bounce: -0.035, sway: 2.6 }),
  hurried: way({ step: 1.3, lift: 0.9, lean: -0.25, head: 0.1, swing: 1.25, bend: 0.75, sway: 0.6 }),
  elder: way({ step: 1.35, lift: 0.5, wide: 0.02, swing: 0.45, sway: 1.4 }),
  child: way({ step: 1.18, lift: 1.15, wide: -0.012, chest: 0.05, head: 0.04, swing: 1.35, out: 0.2, bend: 0.25, bounce: 0.085, sway: 1.5 }),
}
export type Gait = keyof typeof GAITS
// the five a grown person gets by number
export const GROWN: Gait[] = ['proud', 'tired', 'light', 'heavy', 'hurried']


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
