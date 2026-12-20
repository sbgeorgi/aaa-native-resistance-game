import { useState, type ReactNode } from 'react'
import {
  ArrowRightLeft,
  CircleDollarSign,
  Feather,
  Fish,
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
import { items, tidePath, weapons, recipes, skillGroups, WEAPON_BASE_BY_INDEX, type Stock } from '@/game/catalog'
import {
  AFFIX_FAMILY_BY_ID, BASE_BY_ID, ORBS, RARITY_COLORS, applyOrb, applySigil, baseFitsSlot, equipItem, salvageItem,
  type ItemInstance, type Slot,
} from '@/game/items'
import { toggleLock } from '@/game/items/craft'
import { add, consume, equipGear, has, maxHp, maxSpirit, maxStamina, xpTarget } from '@/game/journey'
import { sound } from '@/game/sound'
import type { PanelProps } from './Panels'
import { GoldDiamond } from './Ornaments'
import { GearSlots, SLOT_LABEL } from './armory/GearSlots'
import { Item3DViewer } from './armory/Item3DViewer'
import { ItemTooltipCard, STAT_LABEL, itemName } from './armory/ItemTooltipCard'

export const itemIcon = (id: string) => {
  const item = items[id]
  if (item?.icon) return <i className="supply" style={{ backgroundImage: `url(/art/${item.icon}.webp)` }} />
  if (id === 'reef_fish') return <Fish />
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
    [mode, setMode] = useState<'items' | 'inventory'>('items'),
    [slot, setSlot] = useState<Slot>('weapon'),
    [focus, setFocus] = useState(''),
    [confirm, setConfirm] = useState('') // uid awaiting a second Salvage click (set, unique, ancestral)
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
  // Equipment tab (SPEC2 §9.1): the focus is the paper doll, which takes the tab height; the side column lists the selected slot's
  // gear (worn first, then stash), previews and compares the picked item, and for the weapon slot keeps the school list.
  const equipment = () => {
    const worn = j.equipped[slot],
      fits = j.stash.filter((it) => BASE_BY_ID[it.baseId] && baseFitsSlot(BASE_BY_ID[it.baseId], slot)),
      shown = worn ? [worn, ...fits] : fits,
      pick = shown.find((it) => it.uid === focus) ?? shown[0],
      base = pick && BASE_BY_ID[pick.baseId],
      // A weapon item follows its school's story lock as well as its level (equipGear checks the level only).
      lock = (it: ItemInstance) => {
        const school = BASE_BY_ID[it.baseId]?.weaponSchool
        return school !== undefined && !has(j, weapons[school].requires) ? weapons[school].hint : ''
      },
      why = pick && pick !== worn ? (base && j.level < base.reqLevel ? `Needs level ${base.reqLevel}` : lock(pick)) : '',
      precious = pick && ['set', 'unique', 'ancestral'].includes(pick.rarity),
      affixName = (family: string) => (AFFIX_FAMILY_BY_ID[family] ? STAT_LABEL[AFFIX_FAMILY_BY_ID[family].stat] : family)
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7em', flex: 1, minHeight: 0 }}>
        <span className="eyebrow">
          Level {j.level} · {j.xp} / {xpTarget(j)} XP · Stash {j.stash.length}
        </span>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr)',
            gap: '3%',
          }}
        >
          <GearSlots
            equipped={j.equipped}
            selected={slot}
            onSelect={(n) => {
              setSlot(n)
              setFocus('')
              setConfirm('')
            }}
          />
          <aside style={{ minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.7em' }}>
            {pick && <Item3DViewer item={pick} />}
            {pick && <ItemTooltipCard item={pick} j={j} equipped={pick === worn} slot={slot} />}
            {pick && (
              <div style={{ display: 'flex', gap: '0.6em', alignItems: 'center' }}>
                {pick !== worn && (
                  <button
                    className="primary"
                    disabled={!!why}
                    title={why || undefined}
                    onClick={() => {
                      // A ring goes to the ring slot the player picked; equipGear would take the first empty ring, else ring1
                      const r = slot === 'ring1' || slot === 'ring2' ? equipItem(j, pick, slot) : equipGear(j, pick)
                      if (!r.ok) return note(r.reason ?? 'Cannot equip')
                      j.hp = Math.min(j.hp, maxHp(j))
                      j.spirit = Math.min(j.spirit, maxSpirit(j))
                      j.stamina = Math.min(j.stamina, maxStamina(j))
                      setFocus('')
                      done(itemName(pick) + ' equipped')
                    }}
                  >
                    {why || 'Equip'}
                  </button>
                )}
                <button
                  aria-pressed={!!pick.locked}
                  title="A locked item cannot be salvaged or annulled"
                  onClick={() => {
                    toggleLock(j, pick.uid)
                    setConfirm('')
                    done()
                  }}
                >
                  <Lock />
                  {pick.locked ? 'Locked' : 'Lock'}
                </button>
                {pick !== worn && (
                  <button
                    disabled={!!pick.locked}
                    title={pick.locked ? 'Unlock to salvage' : undefined}
                    onClick={() => {
                      // Set, unique and ancestral items ask twice: salvage cannot be undone
                      if (precious && confirm !== pick.uid) return setConfirm(pick.uid)
                      setConfirm('')
                      const r = salvageItem(j, pick.uid)
                      if (r) done(`Salvaged · +${r.tidestones} tidestones`)
                    }}
                  >
                    {confirm === pick.uid ? `Destroy ${pick.rarity}? Confirm` : 'Salvage'}
                  </button>
                )}
              </div>
            )}
            {pick && (
              // Crafting (SPEC2 §7.1-7.2): orbs the player holds, and the never-worse sigil reroll per affix on a rare item
              <div style={{ display: 'flex', gap: '0.4em', flexWrap: 'wrap' }}>
                {ORBS.filter((o) => (j.inventory[o.id] || 0) > 0).map((o) => (
                  <button
                    key={o.id}
                    title={o.name}
                    onClick={() => {
                      const r = applyOrb(j, pick.uid, o.id, Math.random)
                      if (r.ok) done(`${o.name} · ${itemName(pick)}`)
                      else note(r.reason ?? 'Cannot craft')
                    }}
                  >
                    {o.name.replace(/^Orb of /, '')} ×{j.inventory[o.id]}
                  </button>
                ))}
                {pick.rarity === 'rare' &&
                  (j.inventory.sigil_shard || 0) > 0 &&
                  (j.inventory.tidestone || 0) > 0 &&
                  pick.affixes.map((a) => (
                    <button
                      key={a.family}
                      title="Sigil reroll: keeps the better value · 1 sigil shard + 1 tidestone"
                      onClick={() => {
                        const r = applySigil(j, pick.uid, a.family, Math.random)
                        if (r.ok) done(`Sigil · ${affixName(a.family)}`)
                        else note(r.reason ?? 'Cannot craft')
                      }}
                    >
                      Sigil · {affixName(a.family)}
                    </button>
                  ))}
              </div>
            )}
            <div className="equipment-list">
              {shown.map((it) => (
                <button
                  key={it.uid}
                  className={it === pick ? 'equipped-row' : ''}
                  onClick={() => {
                    setFocus(it.uid)
                    setConfirm('')
                  }}
                >
                  <span>
                    <strong style={{ color: RARITY_COLORS[it.rarity].hex }}>{itemName(it)}</strong>
                    <em>iLvl {it.ilvl}</em>
                  </span>
                  {it === worn ? <GoldDiamond /> : it.locked && <Lock aria-label="Locked" />}
                </button>
              ))}
              {!shown.length && <p>No {SLOT_LABEL[slot].toLowerCase()} yet. Foes drop gear.</p>}
              {slot === 'weapon' &&
                weapons.map((w, n) => {
                  const req = BASE_BY_ID[WEAPON_BASE_BY_INDEX[n]]?.reqLevel ?? 1,
                    locked = !has(j, w.requires) || j.level < req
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
                        <em>{!has(j, w.requires) ? w.hint : locked ? `Needs level ${req}` : w.school + '  ·  ' + w.power + ' power'}</em>
                      </span>
                      {locked ? <Lock /> : j.weapon === n ? <GoldDiamond /> : <span>School</span>}
                    </button>
                  )
                })}
            </div>
          </aside>
        </div>
      </div>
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
      <div
        className="pack-scroll"
        style={tab === 'Equipment' ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : undefined}
      >
        {tab === 'Equipment' ? (
          equipment()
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
                    <em>{tab === 'Buy' ? `${items[n].buy} guanín` : `× ${view[n] || 0}`}</em>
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
