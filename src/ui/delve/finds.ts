// The best drops of the run in hand, for the tally. The HUD notes them: it sees every drop and is gone when the tally shows.
import { RARITIES_ORDER, type ItemInstance } from '@/game/items/types'

let site = -1,
  secs = 0,
  finds: ItemInstance[] = []

/** Call on every run frame: a new run forgets the list, and only a drop that has just landed counts
 *  (life.drop keeps the last banner drop for good, from the surface or an older run) */
export function noteFind(run: { site: number; secs: number }, drop: { item: ItemInstance; t: number } | null, now: number) {
  // going deeper carries the run's clock over; a fresh run starts it again
  if (run.site !== site || run.secs < secs - 1) finds = []
  ;({ site, secs } = run)
  const item = drop && now - drop.t < 3 ? drop.item : null
  if (!item || finds.some((f) => f.uid === item.uid)) return
  finds = [...finds, item].sort((a, b) => RARITIES_ORDER.indexOf(b.rarity) - RARITIES_ORDER.indexOf(a.rarity)).slice(0, 3)
}
export const bestFinds = () => finds
