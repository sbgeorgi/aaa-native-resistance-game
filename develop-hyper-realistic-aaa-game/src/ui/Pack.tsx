import { useState, type ReactNode } from 'react'
import {
  ArrowRightLeft,
  CircleDollarSign,
  Feather,
  Gem,
  HandCoins,
  Heart,
  Leaf,
  Lock,
  PackageOpen,
  Shell,
  Sparkles,
  Trees,
  Wheat,
} from 'lucide-react'
import { items, tidePath, weapons, recipes, skillGroups, type Stock } from '@/game/catalog'
import { add, consume, has, maxHp, maxSpirit, xpTarget } from '@/game/journey'
import { sound } from '@/game/sound'
import type { PanelProps } from './Panels'
import { GoldDiamond } from './Ornaments'

export const itemIcon = (id: string) => {
  const item = items[id],
    index = [
      'guava',
      'bread',
      'leaf',
      'salve',
      'tonic',
      'yuca',
      'cord',
      'wood',
      'shard',
      'jade',
      'conch',
      'shell',
      'pearl',
      'part',
      'sail',
      'charm',
    ].indexOf(id)
  if (index >= 0)
    return (
      <i
        className="supply"
        style={{ backgroundPosition: `${((index % 4) * 100) / 3}% ${(Math.floor(index / 4) * 100) / 3}%` }}
      />
    )
  const Icon =
    (
      {
        Herb: Leaf,
        Root: Leaf,
        Food: Wheat,
        Medicine: Heart,
        Spirit: Sparkles,
        Timber: Trees,
        Relic: Feather,
        Trade: Shell,
        Stone: Gem,
        Fiber: PackageOpen,
      } as Record<string, typeof Gem>
    )[item?.kind] || Gem
  return <Icon />
}
export function Pack({ panel, game, j, refresh, note }: PanelProps) {
  const market = panel.type === 'market',
    storage = panel.type === 'storage'
  const [tab, setTab] = useState(market ? 'Buy' : storage ? 'Village vault' : 'Backpack'),
    [item, setItem] = useState('guava'),
    [mode, setMode] = useState<'items' | 'inventory'>('items')
  if (!j || !game) return null
  const unlocked = has(j, 'ship_caravel'),
    tabs = market
      ? ['Buy', 'Sell', 'Barter', 'Craft']
      : storage
        ? ['Village vault', ...(unlocked ? ['Ship hold'] : []), 'Craft']
        : [
            'Backpack',
            'Equipment',
            'Tide Path',
            'Craft',
            ...(game.sim.sailing && unlocked ? ['Ship hold'] : []),
          ]
  const s = game.sim,
    stash = tab === 'Ship hold' || tab === 'Village vault',
    bag = tab === 'Ship hold' ? j.hold : tab === 'Village vault' ? j.vault : j.inventory,
    view = stash && mode === 'inventory' ? j.inventory : bag
  function done(msg?: string) {
    refresh()
    sound.play('bell')
    if (msg) note(msg)
  }
  const canPay = (cost: Stock) => Object.entries(cost).every(([id, n]) => (j.inventory[id] || 0) >= n)
  const pay = (cost: Stock) => Object.entries(cost).forEach(([id, n]) => add(j.inventory, id, -n))
  const keys =
    tab === 'Buy' || tab === 'Barter'
      ? Object.keys(items).filter((n) => items[n].buy > 0)
      : Object.keys(view).filter((n) => view[n] > 0 && (!market || items[n].sell > 0))
  const id = keys.includes(item) ? item : keys[0],
    v = items[id],
    amount = view[id] || 0,
    swap = Object.keys(j.inventory).find(
      (n) =>
        j.inventory[n] >= 2 &&
        n !== id &&
        items[n].sell > 0 &&
        items[n].sell >= (v?.sell || 0) * 0.5 &&
        items[n].sell <= (v?.sell || 0) * 1.7,
    )
  const itemDetails = (): ReactNode => {
    if (!v) return <p>No items available here.</p>
    if (stash)
      return (
        <>
          <button
            className="primary"
            disabled={!amount || items[id].kind === 'Relic'}
            onClick={() => {
              add(view, id, -1)
              add(mode === 'inventory' ? bag : j.inventory, id)
              done()
            }}
          >
            <ArrowRightLeft />
            {mode === 'inventory' ? 'Deposit one' : 'Take one'}
          </button>
          {items[id].kind === 'Relic' && <p>Relics stay with Amana.</p>}
        </>
      )
    if (tab === 'Buy')
      return (
        <button
          className="primary"
          disabled={j.gold < v.buy}
          onClick={() => {
            j.gold -= v.buy
            add(j.inventory, id)
            done()
          }}
        >
          <HandCoins />
          Buy · {v.buy} guanín
        </button>
      )
    if (tab === 'Sell')
      return (
        <button
          className="primary"
          onClick={() => {
            j.gold += v.sell
            add(j.inventory, id, -1)
            done()
          }}
        >
          <HandCoins />
          Sell · {v.sell} guanín
        </button>
      )
    if (tab === 'Barter')
      return swap ? (
        <button
          className="primary"
          onClick={() => {
            add(j.inventory, swap, -2)
            add(j.inventory, id)
            done()
          }}
        >
          Trade 2 {items[swap].name.toLowerCase()}
        </button>
      ) : (
        <p>Bring two items of similar value to barter.</p>
      )
    if (v.heal)
      return (
        <button
          className="primary"
          disabled={v.heal > 0 ? j.hp >= maxHp(j) : j.spirit >= maxSpirit(j)}
          onClick={() => {
            if (consume(j, id)) done('Restored')
          }}
        >
          Consume
        </button>
      )
    return (
      <p>
        {v.kind === 'Relic'
          ? 'A keepsake of the journey.'
          : 'Take this to the harbor market or keep it for island stories and crafting.'}
      </p>
    )
  }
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
          <Gem />
          {j.stones}
          <CircleDollarSign />
          {j.gold}
        </div>
      </div>
      <div className="pack-scroll">
        {tab === 'Equipment' ? (
          <div className="equipment-layout">
            <div className="character-card">
              <div>
                <small className="eyebrow">Level {j.level}</small>
                <h2>Amana</h2>
                <p>
                  {j.xp} / {xpTarget(j)} XP
                </p>
              </div>
            </div>
            <div className="equipment-list">
              {weapons.map((w, n) => {
                const locked = !has(j, w.requires)
                return (
                  <button
                    key={w.name}
                    className={n === j.weapon ? 'equipped-row' : ''}
                    disabled={locked}
                    onClick={() => {
                      s.setWeapon(n)
                      done()
                    }}
                  >
                    <span className="item-num">{n + 1}</span>
                    <span>
                      <strong>{w.name}</strong>
                      <em>{locked ? w.hint : w.school + '  ·  ' + w.power + ' power'}</em>
                    </span>
                    {locked ? <Lock /> : j.weapon === n ? <GoldDiamond /> : <span>Equip</span>}
                  </button>
                )
              })}
            </div>
          </div>
        ) : tab === 'Tide Path' ? (
          <>
            <div className="stat-info">
              Earn sunstones by awakening the courts and completing stories. Unlock each path in order.
            </div>
            <div className="skill-grid">
              {skillGroups.map((group, k) => (
                <section key={k}>
                  <h3>
                    <GoldDiamond />
                    {group}
                  </h3>
                  {tidePath.map(([title, desc, cost], n) => {
                    if ((n < 5 ? 0 : n < 10 ? 1 : n < 14 ? 2 : 3) !== k) return null
                    const owned = j.tidePath.includes(n),
                      need =
                        k === 2 && !has(j, 'spirit_ray')
                          ? 'Find the Laughing Ray'
                          : k === 3 && !unlocked
                            ? 'Claim the Free Tide'
                            : n !== [0, 5, 10, 14][k] && !j.tidePath.includes(n - 1)
                              ? 'Previous skill required'
                              : ''
                    return (
                      <button
                        key={title}
                        disabled={!!need || owned || j.stones < cost}
                        className={owned ? 'unlocked' : ''}
                        onClick={() => {
                          j.stones -= cost
                          j.tidePath.push(n)
                          done(title + ' unlocked')
                        }}
                      >
                        <strong>{title}</strong>
                        <em>{desc}</em>
                        <small>{owned ? 'Learned' : need || `${cost} sunstone${cost > 1 ? 's' : ''}`}</small>
                      </button>
                    )
                  })}
                </section>
              ))}
            </div>
          </>
        ) : tab === 'Craft' ? (
          <div className="recipe-grid">
            {recipes.map(({ result, cost }) => (
              <section key={result}>
                <div className="item-icon">{itemIcon(result)}</div>
                <h3>{items[result].name}</h3>
                {Object.entries(cost).map(([id, c]) => (
                  <p key={id}>
                    {items[id].name} · {j.inventory[id] || 0}/{c}
                  </p>
                ))}
                <button
                  disabled={!canPay(cost)}
                  className="primary"
                  onClick={() => {
                    pay(cost)
                    add(j.inventory, result)
                    done('+1 ' + items[result].name)
                  }}
                >
                  Craft
                </button>
              </section>
            ))}
          </div>
        ) : (
          <>
            <div className="pack-top">
              {stash ? (
                <div className="segments">
                  <button onClick={() => setMode('items')} className={mode === 'items' ? 'active' : ''}>
                    Withdraw
                  </button>
                  <button
                    onClick={() => setMode('inventory')}
                    className={mode === 'inventory' ? 'active' : ''}
                  >
                    Deposit
                  </button>
                </div>
              ) : (
                <span>{market ? 'Guanín & barter' : `Level ${j.level} · Amana`}</span>
              )}
              <span>
                <Heart />
                {Math.ceil(j.hp)} / {maxHp(j)}
                <Sparkles />
                {Math.ceil(j.spirit)} / {maxSpirit(j)}
              </span>
            </div>
            <div className="items-layout">
              <div className="items-grid">
                {keys.length === 0 && (
                  <p className="empty-pack">
                    {stash
                      ? 'This storage is empty. Switch between Deposit and Withdraw above.'
                      : 'No items here yet.'}
                  </p>
                )}
                {keys.map((n) => (
                  <button key={n} className={id === n ? 'item selected' : 'item'} onClick={() => setItem(n)}>
                    <div className="item-icon">{itemIcon(n)}</div>
                    {items[n].name}
                    <em>{tab === 'Buy' ? `${items[n].buy} G` : `× ${view[n] || 0}`}</em>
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
