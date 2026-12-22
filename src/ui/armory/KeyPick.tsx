// 0.26 "1 2 3 4": which key holds this charm or food. A lit number is the key it sits on
import type { Journey } from '@/game/journey'
import { stackName } from './ItemTile'
import './loot.css'

export function KeyPick({ j, id, assign, big }: { j: Journey; id: string; assign: (slot: number, id: string) => void; big?: boolean }) {
  return (
    <div className={big ? 'keypick big' : 'keypick'} role="group" aria-label={`Put ${stackName(id)} on a key`}>
      {big && <span aria-hidden>Key</span>}
      {[0, 1, 2, 3].map((n) => (
        <button key={n} type="button" aria-pressed={j.bar[n] === id} aria-label={`Key ${n + 1}`} title={`Put on key ${n + 1}`} onClick={() => assign(n, id)}>
          {n + 1}
        </button>
      ))}
    </div>
  )
}
