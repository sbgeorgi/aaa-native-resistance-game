// 0.26 "1 2 3 4": which key holds this charm or food. A lit number is the key it sits on
import { keyLabel } from '@/game/catalog'
import type { Journey } from '@/game/journey'
import { stackName } from './ItemTile'
import './loot.css'

export const SLOT_KEYS = ['slot1', 'slot2', 'slot3', 'slot4'] as const

export function KeyPick({ j, id, assign, big }: { j: Journey; id: string; assign: (slot: number, id: string) => void; big?: boolean }) {
  return (
    <div className={big ? 'keypick big' : 'keypick'} role="group" aria-label={`Put ${stackName(id)} on a key`}>
      {big && <span aria-hidden>Key</span>}
      {SLOT_KEYS.map((k, n) => [keyLabel(j.settings.binds[k]), n] as const).map(([key, n]) => (
        <button key={n} type="button" aria-pressed={j.bar[n] === id} aria-label={`Key ${key}`} title={`Put on key ${key}`} onClick={() => assign(n, id)}>
          {key}
        </button>
      ))}
    </div>
  )
}
