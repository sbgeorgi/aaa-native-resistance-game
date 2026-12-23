import { useState } from 'react'
import { Lock } from 'lucide-react'
import type { PanelProps } from '../Panels'
import { MAX_CHOSEN_OMENS, OMENS, delveAl, hoardCaches, maxDepth, newRun, omenBonus } from '@/game/delve/rules'
import { LORE } from '@/game/delve/lore'
import { header } from '@/game/places'
import { roman } from './DelveMap'
import './delve.css'

export const VAULT = ['dawn', 'rain', 'root', 'drowned', 'salt', 'star', 'ash', 'iron']
export const vaultArt = (site: number) => `/depths/art/vault-${VAULT[site]}.webp`
export const goods = (gold: number, caches: number) => `${gold} guanín and ${caches} War ${caches === 1 ? 'Cache' : 'Caches'}`

/** The temple door (title 'deeper': the choice after a warden falls) */
export function Threshold({ panel, game, j, close }: PanelProps) {
  const run = panel.title === 'deeper' ? j?.delve?.run : undefined
  // a run left open (here or at another temple) is banked by the next descent: say so
  const open = run ? undefined : j?.delve?.run
  const site = run?.site ?? panel.value ?? 0
  const top = j ? maxDepth(j, site) : 1
  const [picked, setPicked] = useState<string[]>(() => run?.omens.slice(0, MAX_CHOSEN_OMENS) ?? [])
  const [chosen, setDepth] = useState(top)
  if (!game || !j) return null
  const lore = LORE[site]
  const last = !!run && run.depth >= top
  // newRun is pure: what it returns is exactly the floor the button opens, bound omens included
  const next = newRun(j, site, run ? run.depth + 1 : chosen, picked, run)
  const B = omenBonus(next),
    shares = +(1 + B / 50).toFixed(1)
  // what this depth binds by itself; a pick the depth then binds must read as locked, not as yours
  const forced = newRun(j, site, next.depth, [], run).omens,
    chosenOmens = next.omens.filter((id) => !forced.includes(id))
  const act = (f: () => void) => {
    f()
    close()
  }
  return (
    <div className={'threshold' + (last ? ' ended' : '')}>
      <figure className="threshold-art" style={{ backgroundImage: `url(${vaultArt(site)})` }}>
        <figcaption>
          <h2>{header(site)}</h2>
          <p>{lore.line}</p>
          <p className="warden">
            <b>{lore.warden.name}</b>, {lore.warden.title}
          </p>
        </figcaption>
      </figure>
      <div className="threshold-choice">
        {run && (
          <p className="hoard">
            Your hoard holds <b>{goods(run.gold, hoardCaches(run))}</b>. <span>A fall halves it.</span>
          </p>
        )}
        {open && (
          <p className="hoard">
            Descending first surfaces your run at {header(open.site)}: <b>{goods(open.gold, hoardCaches(open))}</b>.
          </p>
        )}
        {!last && (
          <>
            {!run && (
              <div className="depth-chips" role="group" aria-label="Depth">
                <h3>Depth</h3>
                {Array.from({ length: top }, (_, i) => (
                  <button key={i} aria-pressed={chosen === i + 1} aria-label={`Depth ${i + 1}`} onClick={() => setDepth(i + 1)}>
                    {roman(i + 1)}
                  </button>
                ))}
              </div>
            )}
            <h3 className="omen-head">
              Omens<small>optional, up to {MAX_CHOSEN_OMENS}: more danger, more reward</small>
            </h3>
            <div className="omens" role="group" aria-label={`Omens, up to ${MAX_CHOSEN_OMENS}`}>
              {OMENS.map((o) => {
                const bound = forced.includes(o.id),
                  on = chosenOmens.includes(o.id)
                return (
                  <button
                    key={o.id}
                    aria-pressed={on || bound}
                    className={bound ? 'bound' : undefined}
                    disabled={bound || (!on && chosenOmens.length >= MAX_CHOSEN_OMENS)}
                    onClick={() =>
                      setPicked(on ? picked.filter((id) => id !== o.id) : [...picked.filter((id) => forced.includes(id)), ...chosenOmens, o.id])
                    }
                  >
                    <span>
                      {bound && <Lock size={13} aria-label="Bound by the depth" />}
                      {o.name}
                    </span>
                    <b>+{o.B}%</b>
                    <small>
                      {bound && run && !run.omens.includes(o.id) && 'New: '}
                      {o.text}
                    </small>
                  </button>
                )
              })}
            </div>
          </>
        )}
        <div className="threshold-foot">
        {!last && (
          <div className="reward">
            <p className="total">
              <span>
                <b>+{B}%</b> fortune
              </span>
              <span>
                <b>{shares}</b> hoard share{shares === 1 ? '' : 's'}
              </span>
              <span>
                foe level <b>{delveAl(j, next.depth, site)}</b>
              </span>
            </p>
            <p className="rule">War Caches: 1 from one share, 2 from four, 3 from six. Fortune adds gold, XP and magic find.</p>
          </div>
        )}
        <div className="threshold-actions">
          {run && (
            <button className={last ? 'primary' : 'secondary'} onClick={() => act(() => game.sim.ascend())}>
              Surface
            </button>
          )}
          {!last && (
            <button className="primary" onClick={() => act(() => (run ? game.sim.deeper(picked) : game.sim.descend(site, next.depth, picked)))}>
              {run ? `Go deeper, to ${roman(next.depth)}` : 'Descend'}
            </button>
          )}
        </div>
        </div>
      </div>
    </div>
  )
}
