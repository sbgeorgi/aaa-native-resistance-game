import { useState, type ReactNode } from 'react'
import { ArrowRightLeft, Check, CircleDollarSign, Gem, HandCoins, Heart, Lock, Minus, Plus, Sparkles } from 'lucide-react'
import { items, tidePath, recipes, skillGroups, type Stock } from '@/game/catalog'
import { earn } from '@/game/combat'
import { add, has, maxHp, maxSpirit, type Journey } from '@/game/journey'
import { sound } from '@/game/sound'
import { tradeMax } from '@/game/ui-rules'
import type { PanelProps } from './Panels'
import { CharacterScreen, GearVault } from './armory/CharacterScreen'
import { StackIcon, hasStackArt } from './armory/ItemIcon'
import { itemIcon } from './armory/ItemTile'
import { Trader } from './armory/Trader'
import { WarCache } from './armory/WarCache'
import { Collection } from './armory/Collection'
import { CHARMS, type CharmId } from '@/game/satchel'

export { itemIcon }

// Charms have no model render, so they borrow the painted skill picture that matches what they do.
const CHARM_ART: Record<string, string> = {
  fire_gourd: 'flare',
  thunder_conch: 'conch',
  storm_glass: 'bolt',
  glass_ward: 'ward',
  smoke_bundle: 'dusk',
  snare_vine: 'chain',
  caiman_whistle: 'maw',
  breath_pearl: 'surge',
}
// Painted picture of a supply; the line icon only while a file is missing.
function Art({ id }: { id: string }) {
  const [missing, setMissing] = useState(false)
  if (hasStackArt(id)) return <StackIcon id={id} />
  if (missing) return itemIcon(id)
  const src = CHARM_ART[id] ? `/ui/skills/${CHARM_ART[id]}.webp` : `/items/icons/${id}.webp`
  // eslint-disable-next-line @next/next/no-img-element -- a small static webp
  return <img src={src} alt="" draggable={false} onError={() => setMissing(true)} />
}

// One painted picture per node of tidePath, in its order.
const PATH_ART = 'surge vortex eddy ward wave run sun claws aegis flare fork bolt clash eye prow anchor call'.split(' ')
const PATH_START = [0, 5, 10, 14]
const branch = (n: number) => PATH_START.filter((s) => s <= n).length - 1

function TidePath({ j, done }: { j: Journey; done: (msg?: string) => void }) {
  const need = (n: number) =>
    branch(n) === 2 && !has(j, 'spirit_ray')
      ? 'Find the Laughing Ray'
      : branch(n) === 3 && !has(j, 'ship_caravel')
        ? 'Claim the Free Tide'
        : n !== PATH_START[branch(n)] && !j.tidePath.includes(n - 1)
          ? 'Previous skill required'
          : ''
  const owned = (n: number) => j.tidePath.includes(n),
    open = (n: number) => !owned(n) && !need(n),
    canLearn = (n: number) => open(n) && j.stones >= tidePath[n][2]
  const [sel, setSel] = useState(() => Math.max(0, tidePath.findIndex((_, n) => open(n))))
  const learn = (n: number) => {
    if (!canLearn(n)) return
    j.stones -= tidePath[n][2]
    j.tidePath.push(n)
    done(tidePath[n][0] + ' unlocked')
  }
  const [title, desc, cost] = tidePath[sel]
  return (
    <div className="tide-tree">
      <div className="tide-columns">
        {skillGroups.map((group, k) => (
          <section key={group} className={'tide-col tone-' + k}>
            <h3>{group}</h3>
            <ol>
              {tidePath.map(([name, , price], n) =>
                branch(n) !== k ? null : (
                  <li key={name} className={owned(n) ? 'lit' : ''}>
                    <button
                      className={owned(n) ? 'owned' : canLearn(n) ? 'next' : open(n) ? 'open' : 'locked'}
                      aria-pressed={sel === n}
                      onClick={() => setSel(n)}
                      onDoubleClick={() => learn(n)}
                    >
                      <span className="node">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a small static webp */}
                        <img src={`/ui/skills/${PATH_ART[n]}.webp`} alt="" />
                        {owned(n) ? <Check /> : need(n) ? <Lock /> : null}
                      </span>
                      <strong>{name}</strong>
                      <small>
                        {owned(n) ? (
                          'Learned'
                        ) : need(n) ? (
                          'Locked'
                        ) : (
                          <>
                            <Gem aria-hidden="true" /> {price}
                            <span className="sr-only"> sunstones</span>
                          </>
                        )}
                      </small>
                    </button>
                  </li>
                ),
              )}
            </ol>
          </section>
        ))}
      </div>
      <aside className={'tide-detail tone-' + branch(sel)} aria-live="polite">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static webp */}
        <img src={`/ui/skills/${PATH_ART[sel]}.webp`} alt="" />
        <div>
          <span className="eyebrow">{skillGroups[branch(sel)]}</span>
          <h3>{title}</h3>
          <p>{desc}</p>
        </div>
        <button className="primary" disabled={!canLearn(sel)} onClick={() => learn(sel)}>
          {owned(sel) ? 'Learned' : need(sel) || `Learn · ${cost} sunstone${cost > 1 ? 's' : ''}`}
        </button>
        <p className="tide-hint">
          Earn sunstones by awakening the courts and completing stories. Unlock each path in order.
        </p>
      </aside>
    </div>
  )
}
export function Pack({ panel, game, j, refresh, note }: PanelProps) {
  const market = panel.type === 'market',
    storage = panel.type === 'storage'
  const [picked, setTab] = useState(market ? 'Buy' : storage ? 'Village vault' : 'Character'),
    [item, setItem] = useState('guava'),
    [qty, setQty] = useState(1),
    [mode, setMode] = useState<'items' | 'inventory'>('items'),
    [cacheShut, setCacheShut] = useState(false) // a waiting War Cache opens with the bag until it is closed
  if (!j || !game) return null
  const unlocked = has(j, 'ship_caravel'),
    tabs = market
      ? ['Buy', 'Sell', 'Barter', 'Gear', 'Craft']
      : storage
        ? ['Village vault', 'Gear vault', ...(unlocked ? ['Ship hold'] : []), 'Craft']
        : ['Character', 'Tide Path', 'Craft', 'Collection', ...(game.sim.sailing && unlocked ? ['Ship hold'] : [])],
    tab = tabs.includes(picked) ? picked : tabs[0]
  const stash = tab === 'Ship hold' || tab === 'Village vault',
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
  const pick = (n: string) => {
    setItem(n)
    setQty(1)
  }
  // One press moves the stepper's number, never above what the purse, the pile or the barter goods allow.
  const max = !v
      ? 0
      : stash || tab === 'Sell'
        ? tradeMax(amount, 1)
        : tab === 'Buy'
          ? tradeMax(j.gold, v.buy)
          : swap
            ? tradeMax(j.inventory[swap], 2)
            : 0,
    count = Math.max(1, Math.min(qty, max))
  const stepper = max > 1 && !(stash && v.kind === 'Relic') && (
    <div className="qty" role="group" aria-label="Quantity">
      <button aria-label="Fewer" disabled={count <= 1} onClick={() => setQty(count - 1)}>
        <Minus />
      </button>
      <output aria-live="polite">{count}</output>
      <button aria-label="More" disabled={count >= max} onClick={() => setQty(count + 1)}>
        <Plus />
      </button>
      <button className="qty-max" disabled={count >= max} onClick={() => setQty(max)}>
        Max {max}
      </button>
    </div>
  )
  // Market and storage rows. The backpack's own actions (equip, consume, salvage, craft) live on the Character tab.
  const itemDetails = (): ReactNode => {
    if (!v) return <p>No items available here.</p>
    if (stash)
      return (
        <>
          <button
            className="primary"
            disabled={!amount || items[id].kind === 'Relic'}
            onClick={() => {
              add(view, id, -count)
              add(mode === 'inventory' ? bag : j.inventory, id, count)
              setQty(1)
              done()
            }}
          >
            <ArrowRightLeft />
            {mode === 'inventory' ? 'Deposit' : 'Take'} {count > 1 ? count : 'one'}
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
            j.gold -= v.buy * count
            add(j.inventory, id, count)
            setQty(1)
            done()
          }}
        >
          <HandCoins />
          Buy {count > 1 && count} · {v.buy * count} guanín
        </button>
      )
    if (tab === 'Sell')
      return (
        <button
          className="primary"
          onClick={() => {
            for (let k = 0; k < count; k++) earn(j, v.sell) // unit by unit, as before
            add(j.inventory, id, -count)
            setQty(1)
            done()
          }}
        >
          <HandCoins />
          Sell {count > 1 && count} · {v.sell * count} guanín
        </button>
      )
    return swap ? (
      <button
        className="primary"
        onClick={() => {
          add(j.inventory, swap, -2 * count)
          add(j.inventory, id, count)
          setQty(1)
          done()
        }}
      >
        <ArrowRightLeft />
        Trade {2 * count} {items[swap].name.toLowerCase()}
      </button>
    ) : (
      <p>Bring two items of similar value to barter.</p>
    )
  }
  const price = (n: string) => (tab === 'Buy' ? items[n].buy : tab === 'Sell' ? items[n].sell : 0)
  const shop = !['Character', 'Gear', 'Gear vault', 'Tide Path', 'Craft', 'Collection'].includes(tab)
  return (
    <div className="pack-content">
      <div style={{ display: 'contents' }} inert={!cacheShut && !!j.cache?.length}>
      <div className="subnav">
        {tabs.map((n) => (
          <button
            key={n}
            onClick={() => {
              setTab(n)
              setMode('items')
              pick('guava')
            }}
            className={n === tab ? 'selected' : ''}
          >
            {n}
          </button>
        ))}
        {!!j.cache?.length && (
          <button onClick={() => setCacheShut(false)}>War Cache ({Math.ceil(j.cache.length / 3)})</button>
        )}
        {stash && (
          <div className="segments">
            {(['items', 'inventory'] as const).map((m) => (
              <button
                key={m}
                onClick={() => {
                  setMode(m)
                  setQty(1)
                }}
                className={mode === m ? 'active' : ''}
              >
                {m === 'items' ? 'Withdraw' : 'Deposit'}
              </button>
            ))}
          </div>
        )}
        {tab !== 'Character' && tab !== 'Collection' && (
          <div className="wallet">
            <span title="Sunstones" aria-label={`${j.stones} sunstones`}>
              <Gem />
              {j.stones}
            </span>
            <span title="Guanín" aria-label={`${j.gold} guanín`}>
              <CircleDollarSign />
              {j.gold}
            </span>
          </div>
        )}
      </div>
      <div
        className={
          'pack-scroll' +
          (tab === 'Character' || tab === 'Gear vault'
            ? ' chr-host'
            : shop
              ? ' shop-host'
              : tab === 'Tide Path'
                ? ' tide-host-tree'
                : '')
        }
      >
        {tab === 'Character' ? (
          <CharacterScreen j={j} game={game} done={done} note={note} />
        ) : tab === 'Gear' ? (
          <Trader j={j} done={done} onCache={() => setCacheShut(false)} />
        ) : tab === 'Collection' ? (
          <Collection j={j} />
        ) : tab === 'Gear vault' ? (
          <GearVault j={j} done={done} note={note} />
        ) : tab === 'Tide Path' ? (
          <TidePath j={j} done={done} />
        ) : tab === 'Craft' ? (
          <div className="recipe-grid">
            {recipes.map(({ result, cost }) => (
              <section key={result}>
                <div className="shop-art">
                  <Art id={result} />
                </div>
                <h3>{items[result].name}</h3>
                <ul>
                  {Object.entries(cost).map(([id, c]) => (
                    <li key={id} className={(j.inventory[id] || 0) < c ? 'short' : ''}>
                      <span className="shop-art">
                        <Art id={id} />
                      </span>
                      {items[id].name} · {j.inventory[id] || 0}/{c}
                    </li>
                  ))}
                </ul>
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
                <button
                  key={n}
                  className={id === n ? 'item selected' : 'item'}
                  aria-pressed={id === n}
                  onClick={() => pick(n)}
                >
                  <span className="shop-art">
                    <Art id={n} />
                  </span>
                  <span className="item-name">{items[n].name}</span>
                  {!!price(n) && (
                    <em className={tab === 'Buy' && j.gold < price(n) ? 'dear' : ''}>
                      <CircleDollarSign aria-hidden="true" />
                      {price(n)}
                      <span className="sr-only"> guanín</span>
                    </em>
                  )}
                  {!!view[n] && <b className="item-count">× {view[n]}</b>}
                </button>
              ))}
            </div>
            <section className="item-summary">
              {v && (
                <>
                  <div className="shop-art hero-art">
                    <Art id={id} key={id} />
                  </div>
                  <div className="item-facts">
                    <h3>{v.name}</h3>
                    <span className="eyebrow">
                      {v.kind} · Held {j.inventory[id] || 0}
                    </span>
                    {v.kind === 'Charm' && (
                      <p>
                        {CHARMS[id as CharmId].text} Ready again after {CHARMS[id as CharmId].cd} s.
                      </p>
                    )}
                    {v.heal && (
                      <>
                        <p>{v.heal > 0 ? `Restores ${v.heal} vitality.` : 'Restores all spirit.'}</p>
                        {/* life and spirit matter here only, beside what restores them */}
                        <p className="item-gauge">
                          {v.heal > 0 ? <Heart aria-label="Vitality" /> : <Sparkles aria-label="Spirit" />}
                          {v.heal > 0
                            ? `${Math.ceil(j.hp)} / ${Math.ceil(maxHp(j))}`
                            : `${Math.ceil(j.spirit)} / ${Math.ceil(maxSpirit(j))}`}
                        </p>
                      </>
                    )}
                  </div>
                </>
              )}
              <div className="item-actions">
                {stepper}
                {itemDetails()}
              </div>
            </section>
          </div>
        )}
      </div>
      </div>
      {!cacheShut && !!j.cache?.length && <WarCache j={j} done={done} onClose={() => setCacheShut(true)} />}
    </div>
  )
}
