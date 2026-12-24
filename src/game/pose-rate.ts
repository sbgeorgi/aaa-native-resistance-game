// How long a person's pose may be held, by how much of them anybody sees. The body still moves every frame; only the limbs wait.
// Free of three.js, so it carries over to the native engine.

/** Metres as a 55 degree lens sees them: every frame inside NEAR, the slowest on-screen rate past FAR */
export const NEAR = 22,
  FAR = 45
/** Actor.pose() takes no step longer than 0.08 s: past it a walker reads as running */
export const LONGEST = 0.075

/** Seconds a pose may be held, 0 = every frame. Every unseen hold is longer than every seen one, so coming into view is always due.
 *  Unseen still means a shadow or a reflection that may show, so it is slowed, never stopped */
export const poseHold = (seen: boolean, away: number) => (seen ? (away < NEAR ? 0 : away < FAR ? 1 / 30 : 1 / 20) : away < NEAR ? 1 / 18 : 1 / 16)

/** `was`: the hold on the frame before. `held`: seconds since the last pose, this frame's `dt` included.
 *  `turn`: the frame plus a number of the actor's own, so the slowed ones share the frames out */
export function poseDue(hold: number, was: number, held: number, dt: number, turn: number) {
  if (dt <= 0 || hold < was || held + dt > LONGEST) return true
  const every = Math.round(hold / dt)
  return every < 2 || turn % every === 0
}
