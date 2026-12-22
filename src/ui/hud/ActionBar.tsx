import { useState, type CSSProperties } from 'react'
import { items, type Action } from '@/game/catalog'
import { maxHp } from '@/game/journey'
import type { SlotView } from '@/game/satchel'
import type { Simulation } from '@/game/simulation'
import { hasStackArt, StackIcon } from '@/ui/armory/ItemIcon'
import { CHARM_ART, skillArt } from './view'

/** The painting that means this action: a charm's skill art, else the supply itself */
export function Art({ id, skill = id ? CHARM_ART[id] : undefined }: { id?: string; skill?: string }) {
  if (!skill && id && hasStackArt(id)) return <StackIcon id={id} size={64} />
  // eslint-disable-next-line @next/next/no-img-element -- a 160 px painting of a few KB
  return <img className="art" src={skillArt(skill ?? 'tide')} alt="" draggable={false} />
}

/** The radial sweep with whole seconds, then one flash when it is ready again */
export function Cool({ left, of }: { left: number; of?: number }) {
  // Without a known length, the longest remainder seen is the whole cooldown
  const [peak, setPeak] = useState(0),
    [ready, setReady] = useState(0)
  const top = left > 0 ? Math.max(peak, of ?? left) : 0
  if (top !== peak) {
    setPeak(top)
    if (!top && peak > 1) setReady(ready + 1) // not for the half second shared by every slot
  }
  return (
    <>
      {left > 0 && (
        <i className="sweep" style={{ '--cd': Math.min(1, left / (of || top || left)) } as CSSProperties}>
          {Math.ceil(left)}
        </i>
      )}
      {ready > 0 && !top && <i key={ready} className="ready" />}
    </>
  )
}

export function ActionBar({ sim, view }: { sim: Simulation; view: SlotView[] }) {
  return (
    <div className="satchel-bar" role="group" aria-label="Action bar">
      {view.map((v, k) => {
        const action = `slot${k + 1}` as Action,
          wait = v.left > 0 ? Math.ceil(v.left) : 0,
          label = v.id ? `${v.name} ×${v.n}${wait ? `, ready in ${wait} s` : ''} (${sim.key(action)})` : `Key ${sim.key(action)}, empty`
        // Pressed on pointer down: a second finger (the first on the stick) never produces a click
        const fire = () => {
          sim.input.down(action)
          sim.input.up(action)
        }
        return (
          <button
            key={k}
            type="button"
            title={label}
            aria-label={label}
            className={'slot' + (!v.n || !v.usable ? ' spent' : '') + (items[v.id]?.heal && sim.j.hp < maxHp(sim.j) * 0.5 && v.n ? ' low' : '')}
            onPointerDown={(e) => e.button === 0 && fire()} // touch and pen report 0 too
            onClick={(e) => !e.detail && fire()} // keyboard and screen readers
            onContextMenu={(e) => e.preventDefault()}
          >
            {v.id && <Art id={v.id} />}
            <Cool left={v.left} of={v.of} />
            {v.id && <b>{v.n}</b>}
            <em>{sim.key(action)}</em>
          </button>
        )
      })}
    </div>
  )
}
