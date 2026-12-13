import { useState } from 'react'
import {
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Backpack,
  Check,
  ChevronRight,
  Gem,
  Heart,
  Package,
  Shield,
  Swords,
} from 'lucide-react'
import { items } from '../content'
import { maxHp, type ItemId, type Journey } from '../game/world'

export function Inventory({
  journey,
  onAction,
  openCache = false,
}: {
  journey: Journey
  onAction: (action: 'equip' | 'store' | 'take' | 'use', id: ItemId) => void
  openCache?: boolean
}) {
  const [source, setSource] = useState<'pack' | 'cache'>(openCache ? 'cache' : 'pack')
  const [filter, setFilter] = useState('All items')
  const [chosen, setChosen] = useState<ItemId>(journey.gear)
  const stock = journey[source]
  const ids = (Object.keys(items) as ItemId[]).filter(
    (id) =>
      stock[id] > 0 &&
      (filter === 'All items' || (filter === 'Equipment' ? items[id].art < 3 : items[id].art >= 3)),
  )
  const id = ids.includes(chosen) ? chosen : ids[0]
  const item = items[id]
  const equipped = id === journey.gear && source === 'pack'
  const total = Object.values(stock).reduce((a, b) => a + b, 0)
  return (
    <main className="book-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="small-diamond" />
            Guardian's belongings
          </div>
          <h1>Inventory</h1>
        </div>
        <div className="page-meta">
          <Heart size={15} />
          {Math.ceil(journey.hp)} / {maxHp(journey)} vitality
        </div>
      </div>
      <div className="inventory-layout">
        <section className="inventory-browser">
          <div className="line-tabs">
            <button className={source === 'pack' ? 'active' : ''} onClick={() => setSource('pack')}>
              <Backpack size={16} />
              My pack
            </button>
            <button className={source === 'cache' ? 'active' : ''} onClick={() => setSource('cache')}>
              <Archive size={16} />
              Camp cache
            </button>
          </div>
          <div className="inventory-filters">
            <select aria-label="Filter inventory" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option>All items</option>
              <option>Equipment</option>
              <option>Supplies & relics</option>
            </select>
            <span>{total} items</span>
          </div>
          <div className="item-grid">
            {ids.map((key) => (
              <button
                className={`item-slot ${id === key ? 'selected' : ''}`}
                key={key}
                onClick={() => setChosen(key)}
                aria-label={`Inspect ${items[key].name}`}
              >
                <img src={`/art/${key}.webp`} alt={items[key].name} />
                <span className="item-quantity">x{stock[key]}</span>
                {journey.gear === key && source === 'pack' && (
                  <span className="slot-equipped">
                    <Check size={11} />
                    Equipped
                  </span>
                )}
                <span className="item-name">{items[key].name}</span>
              </button>
            ))}
          </div>
          {!ids.length && (
            <div className="empty-state">
              <Package size={35} />
              <h3>Nothing here yet</h3>
              <p>
                {source === 'pack'
                  ? 'Try a different filter or retrieve items from camp.'
                  : 'Store items from your pack to fill this cache.'}
              </p>
            </div>
          )}
          <p className="inventory-hint">
            <Shield size={14} />
            {source === 'pack'
              ? 'Your pack travels with you between islands.'
              : 'Your shared camp cache is saved with your journey.'}
          </p>
        </section>
        {item && (
          <aside className="item-detail" key={id}>
            <div className="item-display">
              <img src={`/art/${id}.webp`} alt={item.name} />
              <span className="item-display-mark">
                <Gem size={16} />
              </span>
            </div>
            <div className="item-detail-copy">
              <div className="eyebrow">{item.type}</div>
              <h2>{item.name}</h2>
              <p>{item.note}</p>
              <div className="item-property">
                {item.art < 3 ? <Swords size={15} /> : <Gem size={15} />}
                {item.value}
              </div>
              <p className="item-use-note">{item.detail}</p>
              <div className="item-actions">
                {source === 'cache' ? (
                  <button className="gold-button" onClick={() => onAction('take', id)}>
                    <ArrowUpFromLine size={15} />
                    Take one
                  </button>
                ) : (
                  <>
                    {item.art < 3 && (
                      <button
                        className="gold-button"
                        disabled={equipped}
                        onClick={() => onAction('equip', id)}
                      >
                        {equipped ? <Check size={15} /> : <Swords size={15} />}
                        {equipped ? 'Equipped' : 'Equip item'}
                      </button>
                    )}
                    {id === 'guava' && (
                      <button
                        className="gold-button"
                        disabled={journey.hp >= maxHp(journey)}
                        onClick={() => onAction('use', id)}
                      >
                        <Heart size={15} />
                        {journey.hp >= maxHp(journey) ? 'Full vitality' : 'Eat guava'}
                      </button>
                    )}
                    <button
                      className="outline-button"
                      disabled={equipped && stock[id] < 2}
                      onClick={() => onAction('store', id)}
                    >
                      <ArrowDownToLine size={14} />
                      Store one
                    </button>
                  </>
                )}
              </div>
              {equipped && <span className="item-small-note">Equip another weapon to store this one.</span>}
            </div>
          </aside>
        )}
      </div>
      <div className="page-footnote">
        <ChevronRight size={13} />
        Select an item to inspect, equip, or transfer it.
      </div>
    </main>
  )
}
