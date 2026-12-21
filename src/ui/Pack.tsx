import { useState, type ReactNode } from 'react'
import { ArrowRightLeft, CircleDollarSign, Diamond, Gem, Heart, Sparkles, Waves } from 'lucide-react'
import { items } from '@/game/catalog'
import { add, has, maxHp, maxSpirit } from '@/game/journey'
import { sound } from '@/game/sound'
import type { PanelProps } from './Panels'
import { GoldDiamond } from './Ornaments'
import { Currents } from './Currents'
import { CharacterScreen, GearVault } from './armory/CharacterScreen'
import { itemIcon } from './armory/ItemTile'
import { Recipes, Vendor } from './Vendor'

export { itemIcon }
export function Pack({ panel, game, j, refresh, note }: PanelProps) {
  const market = panel.type === 'market',
    storage = panel.type === 'storage'
  const [tab, setTab] = useState(storage ? 'Village vault' : 'Character'),
    [item, setItem] = useState('guava'),
    [mode, setMode] = useState<'items' | 'inventory'>('items')
  if (!j || !game) return null
  const unlocked = has(j, 'ship_caravel'),
    tabs = storage
      ? ['Village vault', 'Gear vault', ...(unlocked ? ['Ship hold'] : []), 'Craft']
      : ['Character', 'Tide Path', 'Craft', ...(game.sim.sailing && unlocked ? ['Ship hold'] : [])]
  const stash = tab === 'Ship hold' || tab === 'Village vault',
    bag = tab === 'Ship hold' ? j.hold : tab === 'Village vault' ? j.vault : j.inventory,
    view = stash && mode === 'inventory' ? j.inventory : bag
  function done(msg?: string) {
    refresh()
    sound.play('bell')
    if (msg) note(msg)
  }
  const keys = Object.keys(view).filter((n) => view[n] > 0)
  const id = keys.includes(item) ? item : keys[0],
    v = items[id],
    amount = view[id] || 0
  // Storage and ship-hold rows. The backpack's own actions (equip, consume, salvage, craft) live on the Character tab; the market is Vendor.tsx.
  const itemDetails = (): ReactNode =>
    !v ? (
      <p>No items available here.</p>
    ) : (
      <>
        <button
          className="primary"
          disabled={!amount || v.kind === 'Relic'}
          onClick={() => {
            add(view, id, -1)
            add(mode === 'inventory' ? bag : j.inventory, id)
            done()
          }}
        >
          <ArrowRightLeft />
          {mode === 'inventory' ? 'Deposit one' : 'Take one'}
        </button>
        {v.kind === 'Relic' && <p>Relics stay with Amana.</p>}
      </>
    )
  if (market) return <Vendor j={j} done={done} refresh={refresh} />
  return (
    <div className="pack-content">
      <div className="subnav">
        {tabs.map((n) => (
          <button
            key={n}
            onClick={() => {
              setTab(n)
              setMode('items')
              setItem('guava')
            }}
            className={n === tab ? 'selected' : ''}
          >
            {n}
          </button>
        ))}
        <div className="wallet">
          <span title="Sunstones" aria-label={`${j.stones} sunstones`}>
            <Gem />
            {j.stones}
          </span>
          <span title="Guanín" aria-label={`${j.gold} guanín`}>
            <CircleDollarSign />
            {j.gold}
          </span>
          {/* the pouch of the bag screens: shown once here, never again inside the screen (mockup B: currency once per modal) */}
          {(tab === 'Character' || tab === 'Gear vault') && (
            <>
              <span title="Tidestones" aria-label={`${j.inventory.tidestone || 0} tidestones`}>
                <Waves />
                {j.inventory.tidestone || 0}
              </span>
              <span title="Tide prisms" aria-label={`${j.inventory.prism || 0} prisms`}>
                <Diamond />
                {j.inventory.prism || 0}
              </span>
            </>
          )}
        </div>
      </div>
      <div className={tab === 'Character' || tab === 'Gear vault' ? 'pack-scroll chr-host' : 'pack-scroll'}>
        {tab === 'Character' ? (
          <CharacterScreen j={j} game={game} done={done} note={note} />
        ) : tab === 'Gear vault' ? (
          <GearVault j={j} done={done} note={note} />
        ) : tab === 'Tide Path' ? (
          <Currents j={j} done={done} />
        ) : tab === 'Craft' ? (
          <Recipes j={j} done={done} />
        ) : (
          <>
            <div className="pack-top">
              <div className="segments">
                <button onClick={() => setMode('items')} className={mode === 'items' ? 'active' : ''}>
                  Withdraw
                </button>
                <button onClick={() => setMode('inventory')} className={mode === 'inventory' ? 'active' : ''}>
                  Deposit
                </button>
              </div>
              <span>
                <Heart />
                {Math.ceil(j.hp)} / {Math.ceil(maxHp(j))}
                <Sparkles />
                {Math.ceil(j.spirit)} / {Math.ceil(maxSpirit(j))}
              </span>
            </div>
            <div className="items-layout">
              <div className="items-grid">
                {keys.length === 0 && <p className="empty-pack">This storage is empty. Switch between Deposit and Withdraw above.</p>}
                {keys.map((n) => (
                  <button key={n} className={id === n ? 'item selected' : 'item'} onClick={() => setItem(n)}>
                    <div className="item-icon">{itemIcon(n)}</div>
                    {items[n].name}
                    <em>× {view[n] || 0}</em>
                  </button>
                ))}
              </div>
              <section className="item-summary">
                {v && (
                  <>
                    <div className="item-icon">{itemIcon(id)}</div>
                    <h3>{v.name}</h3>
                    <span className="eyebrow">
                      {v.kind} · Held {j.inventory[id] || 0}
                    </span>
                    {v.heal && <p>{v.heal > 0 ? `Restores ${v.heal} vitality.` : 'Restores all spirit.'}</p>}
                  </>
                )}
                {itemDetails()}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
