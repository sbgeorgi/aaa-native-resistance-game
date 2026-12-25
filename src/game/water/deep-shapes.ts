// What stands solid on the sea floor: boxes measured off the drawn models (wreck hulls and masts, court and terrace walls, grotto arch, whale bones). Rules only
import type { DeepSite } from '../deep-sites'
import { part, type Part } from '../solids'
import { step, tau, type Point } from '../world'

// [x, z, half width, half depth, underside, top] six by six, in the model's own frame over its sea bed. An underside over 0 is swum under
const NAO = [0.75, 11.25, 1.5, 0.5, 0, 5, 0.25, -9.75, 0.5, 1.5, 0, 5, 0, -2, 2.25, 0.25, 0, 5, 1.25, -8.75, 0.5, 1, 0, 5, 2, -3, 0.25, 2.25, 0, 5, -1.5, 9.25, 0.25, 1.5, 0, 5, 1, -5.25, 0.25, 1.5, 0, 5, 2.25, 9.5, 0.5, 0.75, 0, 5, -2.25, -8.25, 0.5, 0.5, 0, 5, -1.75, -9.25, 0.5, 0.5, 0, 5, -1.25, -10.25, 0.5, 0.5, 0, 5, -0.75, -2.5, 1, 0.25, 0, 5, -1, 10.25, 0.25, 1, 0, 5, 0.25, -3.25, 0.5, 0.5, 0, 5, 0.5, -7.25, 0.25, 1, 0, 5, 1.5, -2, 0.75, 0.75, 0, 5, 2, -6.75, 0.25, 1, 0, 5, -0.25, -11.25, 0.5, 0.5, 0, 5, 2.5, -3, 0.25, 0.75, 0, 5, 1.25, 9, 1.5, 1.75, 0, 3.2, 0.5, -8.75, 1.75, 1, 0, 3.2, -2.5, 5.5, 0.25, 2.75, 0, 3.2, -1, -5.5, 0.25, 2.25, 0, 3.2, 0.5, 6.5, 0.75, 0.75, 0, 3.2, 2.5, -6, 0.25, 2.25, 0, 3.2, -2, 7.5, 0.25, 2.75, 0, 3.2, 2.75, 7.75, 0.5, 1.5, 0, 3.2, -3, -6.25, 0.25, 1.5, 0, 3.2, 0.25, -6.25, 0.5, 1, 0, 3.2, 3, -3.75, 0.25, 1.5, 0, 3.2, -2.75, 4, 0.5, 1.25, 0, 3.2, -1, 6.75, 0.25, 1, 0, 3.2, -2.5, -8, 0.25, 1.25, 0, 3.2, -0.25, -10, 2, 0.25, 0, 3.2, -0.5, -4, 0.25, 0.75, 0, 3.2, 3.75, -8.25, 0.5, 0.5, 0, 1.7, -2.75, 4, 0.5, 1.75, 0, 1.7, 3, -6, 0.25, 0.75, 0, 1.7, 3.25, 5.75, 0.5, 0.5, 0, 1.7, -1.5, 6.5, 0.25, 0.75, 2.5, 4.4, -1.5, -6.25, 0.25, 1, 1.5, 2.3, 4.25, -0.75, 0.5, 0.5, 1.5, 3.2]
const CANOA = [-0.25, 5.25, 0.5, 0.5, 0, 3.2]
const COURT = [6.5, 0, 0.75, 0.75, 0, 5, -6.25, -5.75, 0.5, 1, 0, 3.2, 6.25, -7.25, 0.5, 1, 0, 3.2, 6.25, 5.25, 0.5, 1, 0, 3.2, 6.75, -3.75, 0.5, 1, 0, 3.2, -6.75, 3.5, 0.5, 0.75, 0, 3.2, -6.25, 7, 0.5, 0.75, 0, 3.2, 5.5, -12.25, 0.75, 0.5, 0, 3.2, -7, 0, 0.25, 0.75, 0, 3.2, -5.5, 12.5, 0.75, 0.75, 0, 1.7, -7, -8.25, 0.75, 0.5, 0, 1.7, -6.25, 0, 0.5, 0.75, 0, 1.7, -6, 3.25, 0.25, 1, 0, 1.7, 6.5, -3.75, 0.75, 1, 0, 1.7, 6.75, -5.75, 0.5, 0.5, 0, 1.7, -7, 5, 0.25, 0.75, 0, 1.7, 7.25, -6.25, 0.5, 0.5, 0, 1.7]
const PLAZA = [0, -5.25, 1.75, 0.5, 0, 5, -3.5, -1, 0.75, 0.75, 0, 5, 3.75, -1.25, 0.5, 0.5, 0, 5, 0, -5.25, 3.25, 0.5, 0, 3.2, 3.5, 2.5, 0.75, 0.75, 0, 3.2, 0, -4.5, 1.25, 0.25, 0, 3.2, 2.5, -4, 0.75, 0.75, 0, 1.7, -2.25, -4.25, 1, 0.5, 0, 1.7, 0, -5.25, 3.75, 0.5, 0, 1.7, -2.25, -2.75, 0.5, 0.5, 0, 1.7, -3.75, 2.25, 0.5, 0.5, 0, 1.7, 3, -3, 0.75, 0.25, 0, 1.7]
// three round legs and the roof over the air bell (a half width below 0 is a round one, of that radius)
const ARCH = [0, -3.3, -1.2, 0, 0, 5.5, 0, -2, -0.9, 0, 0, 5.7, -3.2, 0, -1.2, 0, 0, 5.4, -2, -0.2, -0.8, 0, 0, 5.6, 2.9, 1.6, -1.25, 0, 0, 5.2, 1.8, 1, -0.8, 0, 0, 5.8, 0, 0, -1.6, 0, 3.5, 6]
const WHALE = [0, -0.25, 0.25, 2, 0, 5, -0.25, -1.75, 1.5, 1.5, 0, 3.2, -1.5, 1.75, 0.75, 1.5, 0, 3.2, 2, 1.5, 0.75, 0.75, 0, 3.2, 1.75, -2.25, 0.5, 1, 0, 3.2, -1.25, 1, 1.5, 0.75, 0, 3.2, 0.5, 2.75, 0.75, 0.5, 0, 3.2, 0, -3.5, 1.25, 0.25, 0, 3.2, -0.75, -0.75, 2, 0.5, 0, 3.2, 2.25, -0.75, 0.5, 0.5, 0, 3.2, 2.5, 0.5, 0.75, 0.25, 0, 3.2, 0, 4, 0.75, 0.75, 0, 1.7, -0.25, -3.5, 2, 0.25, 0, 1.7, 3, 0.75, 0.25, 1, 0, 1.7, 0.75, 0.75, 0.5, 0.5, 2.5, 3.1]
// a moray's or a hoard's rock den, as deep-view.ts builds and places it
const DEN = [0, -0.6, 1.2, 0.8, 0, 1.9]

/** The solid boxes of a place; `floor` is the sea bed under a point, which a wreck lies along */
export function sunken(a: DeepSite, floor: (p: Point) => number): Part[] {
  const out: Part[] = [], wreck = a.kind === 'wreck'
  const form = wreck ? (a.n === 1 || a.site >= 8 ? CANOA : NAO) : a.kind === 'ruin' ? (a.n ? PLAZA : COURT) : a.kind === 'grotto' ? ARCH : a.kind === 'whalefall' ? WHALE : null
  if (form) put(out, form, a, a.yaw, floor, wreck, a.y - 0.2)
  if (a.squad === 'den' || a.squad === 'hoard') {
    const at = step(step(a, a.yaw + tau / 4, -a.r * 0.72), a.yaw, -a.r * 0.4)
    put(out, DEN, at, a.yaw - Math.PI / 2, floor, true, 0)
  }
  return out
}
function put(out: Part[], form: number[], at: Point, yaw: number, bed: (p: Point) => number, lies: boolean, level: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  for (let i = 0; i < form.length; i += 6) {
    const x = at.x + form[i] * c - form[i + 1] * s, z = at.z + form[i] * s + form[i + 1] * c, base = lies ? bed({ x, z }) - 0.2 : level
    const w = form[i + 2], hi = base + form[i + 5]
    let lo = base + form[i + 4]
    if (!form[i + 4]) { // a foot goes into the bed all round, also where it falls away: nothing swims in under it
      const u = w < 0 ? -w : w, v = w < 0 ? -w : form[i + 3]
      let low = Math.min(base, bed({ x, z }))
      for (let k = 0; k < 4; k++) {
        const a = k < 2 ? u : -u, b = k % 2 ? v : -v
        low = Math.min(low, bed({ x: x + a * c - b * s, z: z + a * s + b * c }))
      }
      lo = low - 1
    }
    out.push(w < 0 ? part(x, z, 0, 0, -w, -yaw, lo, hi) : part(x, z, w - 0.05, form[i + 3] - 0.05, 0.05, -yaw, lo, hi))
  }
}
