import { useEffect } from 'react'
import { Skull, Sprout, Sun, Waves, Zap } from 'lucide-react'
import type { PanelProps } from '../Panels'
import { boonById, delveAl, type Boon } from '@/game/delve/rules'
import './delve.css'

export const BOON_GLYPH = { Tide: Waves, Sun, Storm: Zap, Root: Sprout, Pact: Skull }
// a boon that grows with the foe level shows today's number, not the formula
const boonText = (b: Boon, al: number) =>
  b.perAl && b.mods ? b.text.replace(/\d+ damage, \+\d+ per foe level/, `${b.mods[0].value + b.perAl * al} damage`) : b.text

/** One of three, after a seal or at the floor shrine. It cannot be dismissed: the offer is part of the run */
export function BoonChoice({ game, j, close }: PanelProps) {
  const run = j?.delve?.run
  const cards = run?.offer?.flatMap((id) => boonById(id) ?? []) ?? []
  const take = (id: string) => {
    game?.sim.takeBoon(id)
    close()
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      // capture: the page's overlay keys were bound first, and they honour defaultPrevented only if this runs before them
      if (cards.length && (e.key === 'Escape' || e.key === 'Backspace')) e.preventDefault()
      const b = !e.repeat && cards[Number(e.key) - 1]
      if (b) {
        e.preventDefault()
        take(b.id)
      }
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  })
  if (!run || !j) return null
  return (
    <>
      <h2>Choose a boon</h2>
      <div className="boons">
        {cards.map((b, i) => {
          const Glyph = BOON_GLYPH[b.school],
            held = run.boons.filter((id) => id === b.id).length
          return (
            <button key={b.id} className="boon" data-school={b.school} onClick={() => take(b.id)}>
              <kbd>{i + 1}</kbd>
              <Glyph aria-hidden />
              <span>{b.name}</span>
              <small>
                {b.school}
                {held > 0 && `, held ${held}`}
              </small>
              <p>{boonText(b, delveAl(j, run.depth))}</p>
            </button>
          )
        })}
      </div>
      {!cards.length && (
        <button className="primary" onClick={close}>
          Walk on
        </button>
      )}
    </>
  )
}
