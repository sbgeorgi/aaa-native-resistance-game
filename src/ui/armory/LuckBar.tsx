'use client'
import { areaLevel, type Journey } from '@/game/journey'
import { campaign } from '@/game/missions'
import { ANCESTRAL_MIN_ILVL, PITY, bandOf, pityGroup } from '@/game/progression'
import type { PityState } from '@/game/items/types'
import './trader.css'

export type LuckRow = { key: string; label: string; n: number; cap: number; how: string; lock?: string }

// The pity counters of spec 4.3 against their caps in the band of the area being played. A locked row says why it cannot move here.
export function luckRows(p: PityState, al: number): LuckRow[] {
  const band = bandOf(al),
    g = pityGroup(band),
    row = (key: string, label: string, n: number, cap: number, how: string, lock?: string): LuckRow => ({ key, label, n: Math.min(n, cap), cap, how, lock })
  return [
    row('legendary', 'Legendary', p.legendary ?? 0, PITY.legendary[g], 'Counts rare or better drops. At the cap the next rare is legendary.'),
    row('unique', 'Unique', p.elite ?? 0, PITY.unique[g], 'Counts elite and boss kills. At the cap the next one drops a unique.'),
    row('set', 'Set', p.set ?? 0, PITY.set[g], 'Counts elite and boss kills. At the cap the next one drops a set piece.'),
    // a boss drops at area level + 3
    row('ancestral', 'Ancestral', p.ancestral ?? 0, PITY.ancestral, `Counts bosses of item level ${ANCESTRAL_MIN_ILVL}+. At the cap the next drops an ancestral.`,
      al + 3 < ANCESTRAL_MIN_ILVL ? `area ${ANCESTRAL_MIN_ILVL - 3}+` : undefined),
    row('mythic', 'Mythic', p.mythic ?? 0, PITY.mythic, 'Counts Abyssal bosses. At the cap the next drops a Mythic.', band !== 'E3' ? 'Abyssal only' : undefined),
  ]
}

export const luckOpen = (j: Pick<Journey, 'roam' | 'mission'>) => j.roam || campaign[j.mission]?.act !== 0

export function LuckBar({ j }: { j: Journey }) {
  if (!luckOpen(j))
    return (
      <p className="lk lk-locked" aria-label="Luck: opens after the Prologue">
        <b>Luck</b> Opens after the Prologue
      </p>
    )
  return (
    <ul className="lk" aria-label="Luck">
      {luckRows(j.pity, areaLevel(j)).map((r) => (
        <li key={r.key} data-rarity={r.key} className={r.lock ? 'locked' : r.n >= r.cap ? 'full' : undefined} title={r.lock ? `${r.how} Locked here: ${r.lock}.` : r.how}>
          <span>{r.label}</span>
          <b>{r.lock ?? (r.n >= r.cap ? 'next' : `${r.n}/${r.cap}`)}</b>
          <i role="progressbar" aria-label={`${r.label} luck`} aria-valuemin={0} aria-valuemax={r.cap} aria-valuenow={r.n}>
            <i style={{ width: `${(100 * r.n) / r.cap}%` }} />
          </i>
        </li>
      ))}
    </ul>
  )
}
