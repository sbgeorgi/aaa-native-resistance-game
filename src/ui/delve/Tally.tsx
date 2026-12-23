import type { PanelProps } from '../Panels'
import { header } from '@/game/places'
import { itemName, RARITY_COLORS } from '@/game/items'
import { ItemIcon } from '@/ui/armory/ItemIcon'
import { bestFinds } from './finds'
import { roman } from './DelveMap'
import { vaultArt } from './Threshold'
import './delve.css'

/** The results of a run that has ended */
export function Tally({ game, close }: PanelProps) {
  const t = game?.sim.delve?.summary
  if (!game || !t)
    return (
      <button className="primary" onClick={close}>
        Return
      </button>
    )
  return (
    <>
      <div className="tally-art" style={{ backgroundImage: `url(${vaultArt(t.site)})` }} />
      <h2>{t.fell ? 'Carried back to the light' : 'Back to the light'}</h2>
      <p>
        {header(t.site)}, depth {roman(t.depth)}
      </p>
      <dl className="tally">
        {(
          [
            ['Time', `${Math.floor(t.secs / 60)}:${String(Math.floor(t.secs % 60)).padStart(2, '0')}`],
            ['Foes slain', t.slain],
            ['Guanín', t.gold],
            ['War Caches', t.caches],
          ] as const
        ).filter(([k, v]) => k !== 'War Caches' || !!v).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {bestFinds().length > 0 && (
        <ul className="finds" aria-label="Best finds">
          {bestFinds().map((item) => (
            <li key={item.uid} style={{ color: RARITY_COLORS[item.rarity].hex }}>
              <ItemIcon item={item} size={30} />
              {itemName(item)}
            </li>
          ))}
        </ul>
      )}
      <div className="threshold-actions">
        <button
          className="secondary"
          onClick={() => {
            close()
            game.sim.menu({ type: 'delve', value: t.site })
          }}
        >
          Descend again
        </button>
        <button className="primary" onClick={close}>
          Return
        </button>
      </div>
    </>
  )
}
