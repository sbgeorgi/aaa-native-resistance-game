// The relic and set log (0.27). The record is journey.foundUniques: unique ids, and "setId/baseId" for a set piece. Pure.
import { BASE_BY_ID, BOSS_LEDGER, SETS, UNIQUES, setIdOf } from './data'
import { SLOTS, type ItemInstance, type JourneyLike, type Slot } from './types'

type Find = Pick<ItemInstance, 'baseId' | 'uniqueId' | 'setId'>
export const findKey = (i: Find) => i.uniqueId ?? (i.setId ? `${i.setId}/${i.baseId}` : undefined)
export function logFind(j: Pick<JourneyLike, 'foundUniques'>, item: Find): void {
  const key = findKey(item)
  if (key && !j.foundUniques?.includes(key)) (j.foundUniques ??= []).push(key)
}
// Seeds the record from what is held: an older save logged no set pieces
export function syncFound(j: Pick<JourneyLike, 'foundUniques' | 'stash' | 'equipped' | 'gearVault'>): void {
  for (const item of [...j.stash, ...Object.values(j.equipped), ...(j.gearVault ?? [])]) if (item) logFind(j, item)
}

export interface Relic {
  key: string
  item: ItemInstance // a plain copy of the piece, for the pictures
  slot: Slot // ring bases count as ring1
  level: number // the lowest item level it drops at
  mythic: boolean
  at: string // the drop gate, short: the niche's line
  from: string // who drops it and the gate, for the dialog
}
function relic(baseId: string, ids: { uniqueId: string } | { setId: string }, minIlvl = 1, mythic = false): Relic {
  const base = BASE_BY_ID[baseId],
    level = Math.max(minIlvl, base.reqLevel),
    id = 'uniqueId' in ids ? ids.uniqueId : '',
    chase = Object.keys(BOSS_LEDGER).find((boss) => BOSS_LEDGER[boss].chase.includes(id)),
    key = findKey({ baseId, ...ids })!,
    at = `Item level\u00a0${level}+${chase ? ` · likelier from ${chase}` : ''}`
  return {
    key,
    item: { uid: `log:${key}`, baseId, ilvl: level, rarity: 'uniqueId' in ids ? 'unique' : 'set', affixes: [], ...ids },
    slot: base.slot === 'ring2' ? 'ring1' : base.slot,
    level,
    mythic,
    at,
    from: `${mythic ? 'Bosses drop it' : 'Any foe drops it'} · ${at}`,
  }
}
export const RELICS: readonly Relic[] = UNIQUES.map((u) => relic(u.baseId, { uniqueId: u.id }, u.minIlvl, !!u.mythic)).sort(
  (a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || a.level - b.level,
)
// A uniquesOnly set (the shell-trader's four) has no green pieces: its row shows the uniques themselves
export const RELIC_SETS = SETS.map((set) => ({
  set,
  pieces: set.allowedBases.map((b) => {
    const own = set.uniquesOnly && UNIQUES.find((u) => u.set === set.id && u.baseId === b)
    return own ? RELICS.find((r) => r.key === own.id)! : relic(b, { setId: set.id })
  }),
}))
// The same count stats.ts grants bonuses by: distinct bases, one more with the Ring of the First Canoe
export function wornPieces(j: Pick<JourneyLike, 'equipped'>, setId: string): number {
  const worn = Object.values(j.equipped).filter((e) => !!e),
    n = new Set(worn.filter((e) => setIdOf(e) === setId).map((e) => e.baseId)).size
  return n && n + Number(worn.some((e) => e.uniqueId === 'm_firstcanoe'))
}
