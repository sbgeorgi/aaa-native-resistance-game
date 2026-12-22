// The harbour market (mockup B): gear rack with a docked compare card, War Cache with its odds, provisions, sell, barter, craft.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowDown, ArrowUp, CircleDollarSign, Gem, HandCoins, Heart, Lock, Sparkles, X } from 'lucide-react'
import { items, recipes, type Stock } from '@/game/catalog'
import { add, maxHp, maxSpirit, type Journey } from '@/game/journey'
import { LEGENDARY_CHANCE, LEGENDARY_MIN_ILVL, bandOf, rarityWeights } from '@/game/progression'
import {
  AFFIX_FAMILY_BY_ID,
  RARITY_COLORS,
  rarityLabel,
  SALVAGE_TIDESTONES,
  buyCache,
  buyRack,
  cachePrice,
  familyText,
  itemPower,
  rackPrice,
  restockCost,
  restockVendor,
  salvageItem,
  vendorRack,
  type ItemInstance,
} from '@/game/items'
import type { VendorState } from '@/game/items/types'
import { ItemIcon } from './armory/ItemIcon'
import { ItemTooltipCard, cap, itemName } from './armory/ItemTooltipCard'
import { itemIcon, salvageText } from './armory/ItemTile'
import './vendor-b.css'

type Done = (msg?: string) => void

// Module level, not inside a component: the journey is the game's own mutable record.
function trade(j: Journey, gold: number, id: string, n: number) {
  j.gold += gold
  add(j.inventory, id, n)
}

// The provision recipes: the market's Craft tab and the vault's (Pack.tsx).
export function Recipes({ j, done }: { j: Journey; done: Done }) {
  const canPay = (cost: Stock) => Object.entries(cost).every(([id, n]) => (j.inventory[id] || 0) >= n)
  return (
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
              Object.entries(cost).forEach(([id, n]) => add(j.inventory, id, -n))
              add(j.inventory, result)
              done('+1 ' + items[result].name)
            }}
          >
            Craft
          </button>
        </section>
      ))}
    </div>
  )
}

// Odds per card as openCache('vendor') rolls it: the elite row, then the rare-to-legendary sub-roll.
function cacheOdds(level: number): [string, number][] {
  const ilvl = Math.min(73, level + 1) // the cache rolls item level L to L+3, capped at 73
  const w = rarityWeights('elite', 0, ilvl, bandOf(level))
  const legendary = ilvl >= LEGENDARY_MIN_ILVL ? w.rare * LEGENDARY_CHANCE.elite : 0
  const rows: [string, number][] = [
    ['Normal', w.normal],
    ['Magic', w.magic],
    ['Rare', w.rare - legendary],
    ['Legendary', legendary],
    ['Set', w.set],
    ['Unique', w.unique],
    ['Ancestral', w.ancestral],
  ]
  const total = rows.reduce((s, [, n]) => s + n, 0)
  return rows.filter(([, n]) => n > 0).map(([label, n]) => [label, (n * 100) / total])
}

function CacheStrip({ j, done }: { j: Journey; done: Done }) {
  const [why, setWhy] = useState('')
  const price = cachePrice(j),
    blocked = j.cache?.length ? 'Open the waiting War Cache first' : j.gold < price ? `Need ${price - j.gold} more guanín` : ''
  return (
    <section className="vd-cache" aria-label="War Cache">
      <div>
        <h3>War Cache</h3>
        <p>Three cards, keep one; the other two become tidestones.</p>
      </div>
      <dl className="vd-odds" aria-label="Odds per card">
        <dt>Odds per card</dt>
        {cacheOdds(j.level).map(([label, p]) => (
          <dd key={label}>
            {label} <b>{p.toFixed(p < 1 ? 2 : 1)}%</b>
          </dd>
        ))}
      </dl>
      <button
        type="button"
        className="b-btn pri vd-two"
        disabled={!!blocked}
        onClick={() => {
          const r = buyCache(j, Math.random)
          if (!r.ok) return setWhy(cap(r.reason))
          setWhy('')
          done()
        }}
      >
        <span>Buy cache · {price} guanín</span>
        {(blocked || why) && <small>{blocked || why}</small>}
      </button>
    </section>
  )
}

type SortKey = 'name' | 'ilvl' | 'power' | 'price'
const COLUMNS: readonly [SortKey, string][] = [
  ['name', 'Item'],
  ['ilvl', 'Level'],
  ['power', 'Power'],
  ['price', 'Price'],
]
const keyAffixes = (it: ItemInstance) =>
  it.affixes.slice(0, 2).flatMap((a) => (AFFIX_FAMILY_BY_ID[a.family] ? [familyText(AFFIX_FAMILY_BY_ID[a.family], a.value)] : []))

function Rack({ j, done, refresh }: { j: Journey; done: Done; refresh: () => void }) {
  const [pick, setPick] = useState(0),
    [open, setOpen] = useState(false), // phone: the detail is a bottom sheet
    [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null),
    [why, setWhy] = useState('')
  const unsaved = useRef((j.vendor as VendorState | undefined)?.seed === undefined)
  const rack = vendorRack(j, j.vendor?.restocks ?? 0) // writes the vendor seed on the first visit
  useEffect(() => {
    if (!unsaved.current) return
    unsaved.current = false
    refresh() // save the seed, so a reload shows the same rack
  }, [refresh])
  const taken = j.vendor?.taken ?? []
  const rows = rack.map((it, i) => ({ it, i, name: itemName(it), ilvl: it.ilvl, power: itemPower(it), price: rackPrice(it) }))
  if (sort) rows.sort((a, b) => (sort.key === 'name' ? a.name.localeCompare(b.name) : a[sort.key] - b[sort.key]) * sort.dir)
  const sel = rows.find((r) => r.i === pick) ?? rows[0]
  const sold = taken.includes(sel.i),
    short = sel.price - j.gold,
    restock = restockCost(j)
  return (
    <>
      <CacheStrip j={j} done={done} />
      <div className="vd-main">
        <div className="vd-table">
          <div className="vd-row vd-head" role="group" aria-label="Sort the rack">
            {COLUMNS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={'vd-c-' + key}
                aria-pressed={sort?.key === key}
                aria-label={`Sort by ${label.toLowerCase()}`}
                onClick={() => setSort((s) => ({ key, dir: s?.key === key && s.dir === 1 ? -1 : 1 }))}
              >
                {label}
                {sort?.key === key && (sort.dir === 1 ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />)}
              </button>
            ))}
          </div>
          {rows.map(({ it, i, name, ilvl, power, price }) => {
            const c = RARITY_COLORS[it.rarity],
              gone = taken.includes(i)
            return (
              <button
                key={i}
                type="button"
                className={'vd-row vd-item' + (i === sel.i ? ' sel' : '') + (gone ? ' sold' : '')}
                style={{ '--rc': c.hex, '--rbg': c.bg } as CSSProperties}
                aria-current={i === sel.i}
                aria-label={`${name}, ${rarityLabel(it)}, item level ${ilvl}, power ${power}, ${gone ? 'sold' : `${price} guanín`}`}
                onClick={() => {
                  setPick(i)
                  setOpen(true)
                  setWhy('')
                }}
              >
                <span className="vd-c-icon">
                  <ItemIcon item={it} size={56} />
                </span>
                <span className="vd-c-name">{name}</span>
                <span className="vd-c-ilvl">{ilvl}</span>
                <span className="vd-c-affix">
                  {keyAffixes(it).map((t, k) => (
                    <i key={k}>{t}</i>
                  ))}
                </span>
                <span className="vd-c-power">{power}</span>
                <span className={'vd-c-price' + (!gone && price > j.gold ? ' short' : '')}>{gone ? 'Sold' : price}</span>
              </button>
            )
          })}
        </div>
        <aside className={'vd-detail' + (open ? ' open' : '')} aria-label="Selected ware">
          <button type="button" className="b-btn vd-close" aria-label="Close details" onClick={() => setOpen(false)}>
            <X size={18} aria-hidden />
          </button>
          <div className="vd-card">
            <ItemTooltipCard item={sel.it} j={j} />
          </div>
          <button
            type="button"
            className="b-btn pri vd-two"
            disabled={sold || short > 0}
            onClick={() => {
              const r = buyRack(j, sel.i)
              if (!r.ok) return setWhy(cap(r.reason))
              setOpen(false)
              done(`Bought ${sel.name}`)
            }}
          >
            <span>{sold ? 'Sold' : `Buy · ${sel.price} guanín`}</span>
            <small className="vd-what">{sel.name}</small>
            {!sold && (short > 0 || why) && <small>{short > 0 ? `Need ${short} more guanín` : why}</small>}
          </button>
        </aside>
      </div>
      <div className="vd-bar">
        <span>New wares: the restock price resets after a mission.</span>
        <button
          type="button"
          className="b-btn"
          disabled={j.gold < restock}
          onClick={() => {
            if (!restockVendor(j).ok) return
            setPick(0)
            setWhy('')
            done()
          }}
        >
          Restock · {restock} guanín
        </button>
      </div>
    </>
  )
}

// Pack gear for tidestones (there is no gear sale). Locked and favourite pieces are kept; anything rare or better asks twice.
function GearSalvage({ j, done }: { j: Journey; done: Done }) {
  const [armed, setArmed] = useState('')
  return (
    <section className="vd-salvage" aria-label="Salvage pack gear">
      <h3>Pack gear</h3>
      <p>Traders will not take gear: salvage it for tidestones. Locked and favourite pieces are protected.</p>
      {!j.stash.length && <p>No gear in the pack.</p>}
      <ul>
        {j.stash.map((it) => {
          const c = RARITY_COLORS[it.rarity],
            name = itemName(it),
            kept = it.locked ? 'Locked' : it.fav ? 'Favourite' : '',
            ask = it.rarity !== 'normal' && it.rarity !== 'magic'
          return (
            <li key={it.uid} style={{ '--rc': c.hex } as CSSProperties}>
              <ItemIcon item={it} size={36} />
              <span className="vd-c-name">
                {name}
                <small>
                  {rarityLabel(it)} · item level {it.ilvl}
                </small>
              </span>
              {kept ? (
                <span className="vd-kept">
                  <Lock size={14} aria-hidden />
                  {kept}
                </span>
              ) : (
                <button
                  type="button"
                  className={'b-btn' + (armed === it.uid ? ' vd-armed' : '')}
                  aria-label={armed === it.uid ? `Confirm salvage of ${name}` : `Salvage ${name}`}
                  onClick={() => {
                    if (ask && armed !== it.uid) return setArmed(it.uid)
                    setArmed('')
                    const r = salvageItem(j, it.uid)
                    if (r) done(salvageText(r))
                  }}
                >
                  {armed === it.uid ? `Destroy this ${rarityLabel(it).toLowerCase()}?` : `Salvage · +${SALVAGE_TIDESTONES[it.rarity]} tidestones`}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// Provisions, Sell and Barter: the goods grid with its one action.
function Goods({ j, tab, done }: { j: Journey; tab: 'Provisions' | 'Sell' | 'Barter'; done: Done }) {
  const [item, setItem] = useState('guava')
  const keys =
    tab === 'Sell'
      ? Object.keys(j.inventory).filter((n) => j.inventory[n] > 0 && (items[n]?.sell ?? 0) > 0)
      : Object.keys(items).filter((n) => items[n].buy > 0)
  const id = keys.includes(item) ? item : keys[0],
    v = items[id],
    swap = Object.keys(j.inventory).find(
      (n) =>
        j.inventory[n] >= 2 &&
        n !== id &&
        (items[n]?.sell ?? 0) > 0 &&
        items[n].sell >= (v?.sell || 0) * 0.5 &&
        items[n].sell <= (v?.sell || 0) * 1.7,
    )
  return (
    <>
      <div className="pack-top">
        <span>Guanín &amp; barter</span>
        <span>
          <Heart />
          {Math.ceil(j.hp)} / {Math.ceil(maxHp(j))}
          <Sparkles />
          {Math.ceil(j.spirit)} / {Math.ceil(maxSpirit(j))}
        </span>
      </div>
      <div className="items-layout">
        <div className="items-grid">
          {keys.length === 0 && <p className="empty-pack">No items here yet.</p>}
          {keys.map((n) => (
            <button key={n} className={id === n ? 'item selected' : 'item'} onClick={() => setItem(n)}>
              <div className="item-icon">{itemIcon(n)}</div>
              {items[n].name}
              <em>{tab === 'Provisions' ? `${items[n].buy} guanín` : `× ${j.inventory[n] || 0}`}</em>
            </button>
          ))}
        </div>
        <section className="item-summary">
          {v ? (
            <>
              <div className="item-icon">{itemIcon(id)}</div>
              <h3>{v.name}</h3>
              <span className="eyebrow">
                {v.kind} · Held {j.inventory[id] || 0}
              </span>
              {v.heal && <p>{v.heal > 0 ? `Restores ${v.heal} vitality.` : 'Restores all spirit.'}</p>}
              {tab === 'Provisions' ? (
                <button
                  className="primary"
                  disabled={j.gold < v.buy}
                  onClick={() => {
                    trade(j, -v.buy, id, 1)
                    done()
                  }}
                >
                  <HandCoins />
                  Buy · {v.buy} guanín
                </button>
              ) : tab === 'Sell' ? (
                <button
                  className="primary"
                  onClick={() => {
                    trade(j, v.sell, id, -1)
                    done()
                  }}
                >
                  <HandCoins />
                  Sell · {v.sell} guanín
                </button>
              ) : swap ? (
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
              )}
            </>
          ) : (
            <p>No items available here.</p>
          )}
        </section>
      </div>
      {tab === 'Sell' && <GearSalvage j={j} done={done} />}
    </>
  )
}

const TABS = ['Gear rack', 'Provisions', 'Sell', 'Barter', 'Craft'] as const

export function Vendor({ j, done, refresh }: { j: Journey; done: Done; refresh: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Gear rack')
  return (
    <div className="pack-content">
      <div className="subnav">
        {TABS.map((n) => (
          <button key={n} type="button" className={n === tab ? 'selected' : ''} onClick={() => setTab(n)}>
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
        </div>
      </div>
      <div className="pack-scroll vd">
        {tab === 'Gear rack' ? (
          <Rack j={j} done={done} refresh={refresh} />
        ) : tab === 'Craft' ? (
          <Recipes j={j} done={done} />
        ) : (
          <Goods key={tab} j={j} tab={tab} done={done} />
        )}
      </div>
    </div>
  )
}
