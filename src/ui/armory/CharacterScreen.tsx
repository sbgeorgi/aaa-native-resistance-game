'use client'
// The Character tab of the inventory panel (0.19 Armory), mockup B "Navigator's Ledger": the left column is the equipment list
// (ten slot rows) over a compact stat ledger; the Inventory view puts the item grid in the middle and a pinned detail card on the
// right, the Hero view puts the live hero beside the full stat ledger. One screen, two views, one set of handlers.
import './character.css'
import './character-b.css'
import './ledger-b.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type DragEvent, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { ArrowDownWideNarrow, Eye, Feather, Gem, Hammer, Lock, Package, Search, Trash2, Wheat } from 'lucide-react'
import { items, weapons, WEAPON_BASE_BY_INDEX } from '@/game/catalog'
import {
  AFFIX_FAMILY_BY_ID, BASE_BY_ID, ORBS, RARITIES_ORDER, RARITY_COLORS, SLOTS,
  applyOrb, applySigil, baseFitsSlot, equipItem, isMythic, itemPower, rarityLabel, salvageItem, weaponPower,
  salvageJunk, targetSlot, toggleJunk, unequipItem, GEAR_VAULT_MAX, moveFromVault, moveToVault, type ForgeJourney, type ItemInstance,
  type Slot,
} from '@/game/items'
import { toggleLock } from '@/game/items/craft'
import { STASH_MAX } from '@/game/items/migrate'
import { PITY, bandOf, pityGroup } from '@/game/progression'
import { areaLevel, consume, equipGear, has, maxHp, maxSpirit, maxStamina, xpTarget, type Journey } from '@/game/journey'
import type { PanelProps } from '../Panels'
import { GoldDiamond } from '../Ornaments'
import { SLOT_ICON, SLOT_LABEL } from './GearSlots'
import { EquipRow } from './ledger/EquipRow'
import { StatLedger } from './ledger/StatLedger'
import { HeroDoll } from './HeroDoll'
import { Item3DViewer } from './Item3DViewer'
import { ItemTile, salvageText, stackKind, stackName } from './ItemTile'
import { ItemTooltipCard, STAT_LABEL, itemName } from './ItemTooltipCard'
import { ForgeBench, useDialog } from './ForgeBench'
import { StatSheet } from './StatSheet'

type Cat = 'gear' | 'socket' | 'supply' | 'material'
type Sort = 'rarity' | 'power' | 'slot' | 'newest'
const CATS: { id: Cat; label: string; Icon: typeof Gem }[] = [
  { id: 'gear', label: 'Gear', Icon: Package },
  { id: 'socket', label: 'Socketables', Icon: Gem },
  { id: 'supply', label: 'Supplies', Icon: Wheat },
  { id: 'material', label: 'Materials', Icon: Feather },
]
const SORTS: Sort[] = ['rarity', 'power', 'slot', 'newest']
const SORT_LABEL: Record<Sort, string> = { rarity: 'Rarity', power: 'Item power', slot: 'Slot', newest: 'Newest' }
const CHIPS: Slot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'legs', 'boots', 'amulet', 'ring1']
type View = 'bag' | 'hero'
// Columns of the item grid on a desktop (character-b.css lays out the same number; phones fit as many as they can).
const COLS = 9
const PRECIOUS = ['legendary', 'set', 'unique', 'ancestral'] // these ask twice before Salvage
const isRing = (s: Slot) => s === 'ring1' || s === 'ring2'
const slotName = (s: Slot) => SLOT_LABEL[s] + (isRing(s) ? ' ' + s.slice(4) : '')
const catOf = (id: string): Cat => {
  const k = stackKind(id)
  return k === 'Gem' || k === 'Glyph' ? 'socket' : k === 'Material' || k === 'Manual' ? 'material' : 'supply'
}
const heal = (id: string) => items[id]?.heal
const describe = (id: string) => {
  const k = stackKind(id),
    h = heal(id)
  if (h) return h > 0 ? `Restores ${h} vitality.` : 'Restores all spirit.'
  if (k === 'Relic') return 'A keepsake of the journey.'
  if (k === 'Gem' || k === 'Glyph' || k === 'Manual') return 'Set into gear or studied at the Forge: pick a gear piece and press Forge.'
  if (k === 'Material') return 'Used to craft and improve gear.'
  return 'Take this to the harbor market or keep it for island stories and crafting.'
}

type Hover = { key: string; el: HTMLElement }
type Drag = { item: ItemInstance; from: Slot | null }
type Props = { j: Journey; game: NonNullable<PanelProps['game']>; done: (msg?: string) => void; note: (message: string) => void }

// Gear can lower the maxima: the same clamps the old Equip button applied.
function clampVitals(j: Journey) {
  j.hp = Math.min(j.hp, maxHp(j))
  j.spirit = Math.min(j.spirit, maxSpirit(j))
  j.stamina = Math.min(j.stamina, maxStamina(j))
}

// A card kept inside the screen root: docked over the pinned detail column where there is one (it must not cover the grid,
// search, filters or worn list), else placed beside its anchor tile.
function Floating({ anchor, root, k, children }: { anchor: HTMLElement; root: RefObject<HTMLDivElement | null>; k: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current,
      r = root.current
    if (!el || !r) return
    const a = (anchor.closest('.eq-row') ?? anchor).getBoundingClientRect(), // a worn row keeps its name readable
      b = r.getBoundingClientRect(),
      w = el.offsetWidth,
      h = el.offsetHeight,
      dock = matchMedia(WIDE).matches && !anchor.closest('.chr-detail') ? r.querySelector<HTMLElement>('.chr-detail:not(.slim)')?.getBoundingClientRect() : undefined,
      visibleW = r.clientWidth,
      visibleH = r.clientHeight - (r.querySelector<HTMLElement>('.chr-foot')?.offsetHeight ?? 0) // keep the key hints readable
    if (dock?.width) {
      el.dataset.docked = 'true'
      el.style.width = el.style.maxWidth = dock.width + 'px'
      el.style.minHeight = dock.height + 'px'
      el.style.left = dock.left - b.left + r.scrollLeft + 'px'
      el.style.top = Math.max(r.scrollTop, Math.min(dock.top - b.top + r.scrollTop, r.scrollTop + visibleH - el.offsetHeight - 4)) + 'px'
      el.style.visibility = 'visible'
      return
    }
    let left = a.right - b.left + r.scrollLeft + 8
    // the 560 px compare card takes the roomier side of the tile; the narrow card takes the right unless it does not fit
    const wide = !!el.querySelector('.cmp-b'),
      leftRoom = a.left - b.left - 12,
      rightRoom = b.right - a.right - 12
    if (wide ? rightRoom < w && leftRoom > rightRoom : left + w > visibleW + r.scrollLeft - 4) left = a.left - b.left + r.scrollLeft - w - 8
    left = Math.max(r.scrollLeft + 4, Math.min(left, r.scrollLeft + visibleW - w - 4))
    const top = Math.max(r.scrollTop + 4, Math.min(a.top - b.top + r.scrollTop, r.scrollTop + visibleH - h - 4))
    el.style.left = left + 'px'
    el.style.top = top + 'px'
    el.style.visibility = 'visible'
  }, [anchor, root, k])
  return (
    <div ref={ref} className="chr-tip" role="tooltip" style={{ visibility: 'hidden' }}>
      {children}
    </div>
  )
}

// Phone landscape: character.css lays the screen out as two scrolling columns, and the detail card moves to the left one.
const SHORT = '(max-height: 500px) and (orientation: landscape)'
const subscribeShort = (cb: () => void) => {
  const m = matchMedia(SHORT)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}
const WIDE = '(min-width: 900px) and (min-height: 501px)' // the pinned detail column exists (character-b.css one-column breakpoint)
const subscribeWide = (cb: () => void) => {
  const m = matchMedia(WIDE)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}

// The inspect popup: a modal dialog that takes focus on open and closes on Escape (shared with the forge bench and the stat sheet).
function InspectPop({ item, height, onClose }: { item: ItemInstance; height: number; onClose: () => void }) {
  const ref = useDialog(onClose)
  return (
    <div className="chr-pop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={`Inspect ${itemName(item)}`} tabIndex={-1} ref={ref}>
        <Item3DViewer item={item} height={height} />
        <button type="button" className="chr-btn b-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

export function CharacterScreen({ j, game, done, note }: Props) {
  const [cat, setCat] = useState<Cat>('gear'),
    [filter, setFilter] = useState<'all' | Slot>('all'),
    [sort, setSort] = useState<Sort>('rarity'),
    [junkMode, setJunkMode] = useState(false),
    [sel, setSel] = useState(''), // uid of a gear piece, or the id of a stack
    [slotSel, setSlotSel] = useState<Slot | null>(null), // the doll slot picked: ring target, and the weapon school list
    [confirm, setConfirm] = useState(''), // uid awaiting a second Salvage click, or 'junk'
    [hover, setHover] = useState<Hover | null>(null),
    [drag, setDrag] = useState<Drag | null>(null),
    [inspect, setInspect] = useState(false),
    [forge, setForge] = useState(''),
    [sheet, setSheet] = useState(false),
    [view, setView] = useState<View>('bag'),
    [query, setQuery] = useState('') // search highlights matches and dims the rest; it never filters
  const root = useRef<HTMLDivElement>(null),
    searchBox = useRef<HTMLInputElement>(null),
    s = game.sim
  // Stable closers: the overlays refocus themselves whenever their onClose changes.
  const closeForge = useCallback(() => setForge(''), []),
    closeSheet = useCallback(() => setSheet(false), []),
    closeInspect = useCallback(() => setInspect(false), [])
  const short = useSyncExternalStore(subscribeShort, () => matchMedia(SHORT).matches, () => false)
  const wide = useSyncExternalStore(subscribeWide, () => matchMedia(WIDE).matches, () => false)
  // The button that opened an overlay gets focus back when the overlay closes.
  const opener = useRef<HTMLElement | null>(null)
  const openFrom = (e: { currentTarget: HTMLElement }, open: () => void) => {
    opener.current = e.currentTarget
    open()
  }

  // ---- what the journey holds ----
  const worn = SLOTS.map((sl) => [sl, j.equipped[sl]] as const),
    wornSlotOf = (uid: string) => worn.find(([, it]) => it?.uid === uid)?.[0] ?? null,
    gearOf = (uid: string): ItemInstance | undefined => worn.find(([, it]) => it?.uid === uid)?.[1] ?? j.stash.find((it) => it.uid === uid),
    baseSlot = (it: ItemInstance): Slot => BASE_BY_ID[it.baseId]?.slot ?? 'weapon'
  const selGear = sel ? gearOf(sel) : undefined,
    selStack = !selGear && sel && (j.inventory[sel] || 0) > 0 ? sel : '',
    selSlot = selGear ? wornSlotOf(selGear.uid) : null
  const counts: Record<Cat, number> = { gear: j.stash.length, socket: 0, supply: 0, material: 0 }
  const stackIds = Object.keys(j.inventory).filter((id) => j.inventory[id] > 0)
  stackIds.forEach((id) => counts[catOf(id)]++)

  const rank = (it: ItemInstance) => RARITIES_ORDER.indexOf(it.rarity),
    slotRank = (it: ItemInstance) => SLOTS.indexOf(baseSlot(it))
  const gearList = j.stash
    .map((it, i) => ({ it, i }))
    .filter(({ it }) => filter === 'all' || baseSlot(it) === filter)
    .sort((a, b) =>
      sort === 'newest'
        ? b.i - a.i
        : sort === 'power'
          ? itemPower(b.it) - itemPower(a.it)
          : sort === 'slot'
            ? slotRank(a.it) - slotRank(b.it) || itemPower(b.it) - itemPower(a.it)
            : rank(b.it) - rank(a.it) || itemPower(b.it) - itemPower(a.it),
    )
    .map(({ it }) => it)
  const stackList = stackIds
    .filter((id) => catOf(id) === cat)
    .sort((a, b) => stackKind(a).localeCompare(stackKind(b)) || a.localeCompare(b, undefined, { numeric: true })) // ids carry kind and grade: a gem's grades sit together
  const junkCount = j.stash.filter((it) => it.junk && !it.locked).length

  // ---- try-on: the hero previews the stash piece under the pointer, else the selected one ----
  const hovered = hover ? j.stash.find((it) => it.uid === hover.key) : undefined,
    tryOn = hovered ?? (selGear && !selSlot ? selGear : undefined)
  const tryTo = (it: ItemInstance): Slot => (isRing(baseSlot(it)) && slotSel && isRing(slotSel) ? slotSel : targetSlot(j.equipped, it))
  const preview = useMemo(
    () => (tryOn && BASE_BY_ID[tryOn.baseId] ? { ...j.equipped, [tryTo(tryOn)]: tryOn } : j.equipped),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tryTo reads only slotSel and the memo inputs below
    [j.equipped, tryOn, slotSel],
  )
  const previewWeapon = tryOn ? (BASE_BY_ID[tryOn.baseId]?.weaponSchool ?? j.weapon) : j.weapon

  // ---- actions ----
  // A weapon follows its school's story lock as well as its level (equipGear checks the level only).
  const lockOf = (it: ItemInstance) => {
    const base = BASE_BY_ID[it.baseId]
    if (!base) return 'Unknown item'
    if (j.level < base.reqLevel) return `Needs level ${base.reqLevel}`
    const school = base.weaponSchool
    return school !== undefined && !has(j, weapons[school].requires) ? weapons[school].hint : ''
  }
  function equip(it: ItemInstance, to?: Slot) {
    const why = lockOf(it)
    if (why) return note(why)
    const base = BASE_BY_ID[it.baseId]
    if (to && !baseFitsSlot(base, to)) return note(`${base.name} does not fit the ${slotName(to).toLowerCase()} slot`)
    // A ring goes to the ring slot that was picked; equipGear would take the first empty ring, else ring1
    const ring = to && isRing(to) ? to : isRing(baseSlot(it)) && slotSel && isRing(slotSel) ? slotSel : undefined
    const r = ring ? equipItem(j, it, ring) : equipGear(j, it)
    if (!r.ok) return note(r.reason ?? 'Cannot equip')
    clampVitals(j)
    setSel(it.uid)
    setSlotSel(null)
    setConfirm('')
    done(itemName(it) + ' equipped')
  }
  function unequip(slot: Slot) {
    const it = j.equipped[slot]
    const r = unequipItem(j, slot)
    if (!r.ok) return note(r.reason ?? 'Cannot unequip')
    clampVitals(j)
    setSlotSel(null)
    done(it ? itemName(it) + ' unequipped' : undefined)
  }
  function eat(id: string) {
    const h = heal(id)
    if (!h) return note(describe(id))
    if (h > 0 ? j.hp >= maxHp(j) : j.spirit >= maxSpirit(j)) return note(h > 0 ? 'Already at full life' : 'Spirit is full')
    if (consume(j, id)) done('Restored')
  }
  const primary = (it: ItemInstance, slot: Slot | null) => (slot ? unequip(slot) : equip(it))
  function pickGear(it: ItemInstance, slot: Slot | null) {
    setSel(it.uid)
    setConfirm('')
    setSlotSel(slot ?? (isRing(baseSlot(it)) && slotSel && isRing(slotSel) ? slotSel : null))
  }
  function pickSlot(slot: Slot, it?: ItemInstance) {
    setConfirm('')
    setSel(it?.uid ?? '')
    setSlotSel(slotSel === slot && slot === 'weapon' ? null : slot)
    setCat('gear')
    setFilter(isRing(slot) ? 'ring1' : slot)
  }
  const junk = (it: ItemInstance) => {
    const r = toggleJunk(j, it.uid)
    if (!r.ok) return note(r.reason ?? 'Cannot mark')
    done()
  }

  // ---- hover and drag plumbing ----
  // touch has no hover: where a tap pins the whole item card (Bag view, tall screen) a floating preview would only cover it.
  // The Hero view and short screens pin the slim line, so there the floating card is the only place to read the item.
  const show = (key: string, el: HTMLElement) => !(view === 'bag' && !short && matchMedia('(hover: none)').matches) && setHover({ key, el })
  const hoverProps = (key: string) => ({
    onMouseEnter: (e: { currentTarget: HTMLElement }) => show(key, e.currentTarget),
    onMouseLeave: () => setHover(null),
    onFocus: (e: { currentTarget: HTMLElement }) => show(key, e.currentTarget),
    onBlur: () => setHover(null),
  })
  const fitsDrop = (slot: Slot) => !!drag && drag.from === null && !!BASE_BY_ID[drag.item.baseId] && baseFitsSlot(BASE_BY_ID[drag.item.baseId], slot)
  const dragProps = (it: ItemInstance, from: Slot | null) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData('text/plain', it.uid)
      e.dataTransfer.effectAllowed = 'move'
      setDrag({ item: it, from })
      setHover(null)
    },
    onDragEnd: () => setDrag(null),
  })

  // ---- pieces of the screen ----
  const q = query.trim().toLowerCase(),
    gearHit = (it: ItemInstance) => !q || `${itemName(it)} ${rarityLabel(it)} ${BASE_BY_ID[it.baseId]?.name ?? ''}`.toLowerCase().includes(q),
    mark = (hit: boolean) => (q ? (hit ? 'hit' : 'dim') : undefined)
  const gearTile = (it: ItemInstance, slot: Slot | null) => (
    <ItemTile
      key={it.uid}
      item={it}
      j={j}
      worn={!!slot}
      className={slot ? undefined : mark(gearHit(it))}
      selected={sel === it.uid}
      onClick={() => (junkMode && !slot ? junk(it) : slot ? pickSlot(slot, it) : pickGear(it, null))}
      onDoubleClick={() => !junkMode && primary(it, slot)}
      onContextMenu={(e) => {
        e.preventDefault()
        primary(it, slot)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        e.preventDefault()
        primary(it, slot)
      }}
      {...dragProps(it, slot)}
      {...hoverProps(it.uid)}
    />
  )
  // One equipment row: the slot's tile (focusable) beside its name and power. The row is also the drop target for a dragged bag piece.
  const eqRow = (slot: Slot) => {
    const it = j.equipped[slot],
      Icon = SLOT_ICON[slot],
      fit = fitsDrop(slot)
    return (
      <EquipRow
        key={slot}
        slot={slot}
        slotLabel={slotName(slot)}
        item={it}
        on={slotSel === slot}
        state={drag ? (fit ? 'fit' : 'nofit') : ''}
        onPick={() => pickSlot(slot, it)}
        onDragOver={(e) => {
          if (!fit) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }}
        onDrop={(e) => {
          if (!fit || !drag) return
          e.preventDefault()
          const d = drag.item
          setDrag(null)
          equip(d, slot)
        }}
        tile={
          it ? (
            gearTile(it, slot)
          ) : (
            <button
              type="button"
              className={'chr-tile chr-slotempty' + (slotSel === slot ? ' on' : '')}
              aria-label={`${slotName(slot)}: empty`}
              onClick={() => pickSlot(slot)}
            >
              <Icon />
            </button>
          )
        }
      />
    )
  }

  const w = weapons[j.weapon],
    xpPct = Math.min(100, Math.round((j.xp / Math.max(1, xpTarget(j))) * 100))

  const chip = (id: 'all' | Slot) => {
    const Icon = id === 'all' ? null : SLOT_ICON[id],
      label = id === 'all' ? 'All' : SLOT_LABEL[id]
    return (
      <button
        key={id}
        type="button"
        className="chr-chip b-chip"
        aria-pressed={filter === id}
        aria-label={label}
        title={label}
        onClick={() => setFilter(id)}
      >
        {Icon ? <Icon /> : label}
      </button>
    )
  }

  const gridCells = () => {
    const list = cat === 'gear' ? gearList : stackList,
      // gear shows exactly the bag's capacity, so the empty cells are free space and not invented room; stacks get five rows
      total = cat === 'gear' ? Math.max(STASH_MAX, list.length) : Math.ceil(Math.max(5 * COLS, list.length) / COLS) * COLS
    const cells: ReactNode[] =
      cat === 'gear'
        ? gearList.map((it) => gearTile(it, null))
        : stackList.map((id) => (
            <ItemTile
              key={id}
              stack={{ id, count: j.inventory[id] }}
              className={mark(!q || stackName(id).toLowerCase().includes(q))}
              selected={sel === id}
              onClick={() => {
                setSel(id)
                setSlotSel(null)
                setConfirm('')
              }}
              onDoubleClick={() => eat(id)}
              onContextMenu={(e) => {
                e.preventDefault()
                eat(id)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                eat(id)
              }}
              {...hoverProps(id)}
            />
          ))
    for (let i = list.length; i < total; i++) cells.push(<div key={'e' + i} className="chr-tile chr-empty" aria-hidden />)
    return cells
  }

  const schools = (
    <div className="equipment-list chr-schools" role="group" aria-label="Weapon schools">
      {weapons.map((sc, n) => {
        const req = BASE_BY_ID[WEAPON_BASE_BY_INDEX[n]]?.reqLevel ?? 1,
          locked = !has(j, sc.requires) || j.level < req
        return (
          <button
            key={sc.name}
            className={n === j.weapon ? 'equipped-row' : ''}
            disabled={locked}
            onClick={() => {
              s.setWeapon(n)
              done()
            }}
          >
            <span className="item-num">{n + 1}</span>
            <span>
              <strong>{sc.name}</strong>
              <em>{!has(j, sc.requires) ? sc.hint : locked ? `Needs level ${req}` : sc.school + '  ·  ' + (n === j.weapon ? Math.round(weaponPower(j.equipped.weapon, n)) + ' power' : sc.power + ' base power')}</em>
            </span>
            {locked ? <Lock /> : j.weapon === n ? <GoldDiamond /> : <span>School</span>}
          </button>
        )
      })}
    </div>
  )

  const affixName = (family: string) => {
    const f = AFFIX_FAMILY_BY_ID[family]
    return f ? (f.stat ? STAT_LABEL[f.stat] : f.label ?? family) : family
  }
  // slim (the Hero view): the name line and the actions only; the Bag view pins the whole item card above them.
  const detail = (slim: boolean) => {
    // with nothing picked, the pinned column shows the weapon in hand instead of an empty third of the screen
    const shown = selGear ?? (!slim && wide && !selStack && cat === 'gear' ? j.equipped.weapon : undefined)
    if (shown) {
      const it = shown,
        selSlot = wornSlotOf(it.uid),
        c = RARITY_COLORS[it.rarity],
        base = BASE_BY_ID[it.baseId],
        why = selSlot ? '' : lockOf(it),
        ringTo = !selSlot && isRing(baseSlot(it)) && slotSel && isRing(slotSel) ? slotSel : null
      return (
        <>
          {slim ? (
            <div className="chr-d-line">
              <b style={{ color: c.hex }}>{itemName(it)}</b>
              <span className="chr-meta">
                {rarityLabel(it)} · iLvl {it.ilvl} · Req {base?.reqLevel ?? 1}
                {selSlot ? ' · worn' : ''}
              </span>
            </div>
          ) : (
            <ItemTooltipCard item={it} j={j} equipped={!!selSlot} slot={ringTo ?? undefined} />
          )}
          <div className="chr-d-actions">
            {selSlot ? (
              <button type="button" className="chr-btn b-btn" disabled={selSlot === 'weapon'} title={selSlot === 'weapon' ? 'Equip another weapon to swap' : undefined} onClick={() => unequip(selSlot)}>
                Unequip
              </button>
            ) : (
              <button type="button" className="chr-btn b-btn pri" disabled={!!why} title={why || undefined} onClick={() => equip(it)}>
                {why || (ringTo ? `Equip · ${slotName(ringTo)}` : 'Equip')}
              </button>
            )}
            <button
              type="button"
              className="chr-btn b-btn chr-ic"
              aria-pressed={!!it.locked}
              title="A locked item cannot be salvaged or annulled"
              onClick={() => {
                toggleLock(j, it.uid)
                setConfirm('')
                done()
              }}
            >
              <Lock />
              {it.locked ? 'Locked' : 'Lock'}
            </button>
            {!selSlot && (
              <button type="button" className="chr-btn b-btn chr-ic" aria-pressed={!!it.junk} title="Mark for bulk salvage" onClick={() => junk(it)}>
                <Trash2 />
                Junk
              </button>
            )}
            {!selSlot && (
              <button
                type="button"
                className="chr-btn b-btn"
                disabled={!!it.locked}
                title={it.locked ? 'Unlock to salvage' : undefined}
                onClick={() => {
                  // Legendary, set, unique and ancestral items ask twice: salvage cannot be undone
                  if (PRECIOUS.includes(it.rarity) && confirm !== it.uid) return setConfirm(it.uid)
                  setConfirm('')
                  const r = salvageItem(j, it.uid)
                  if (r) {
                    setSel('')
                    done(salvageText(r))
                  }
                }}
              >
                {confirm === it.uid ? `Destroy ${isMythic(it) ? 'mythic' : it.rarity}? Confirm` : 'Salvage'}
              </button>
            )}
            <button type="button" className="chr-btn b-btn chr-ic" onClick={(e) => openFrom(e, () => setForge(it.uid))}>
              <Hammer />
              Forge
            </button>
            <button type="button" className="chr-btn b-btn chr-ic" onClick={(e) => { setSel(it.uid); openFrom(e, () => setInspect(true)) }}>
              <Eye />
              Inspect
            </button>
          </div>
          {(ORBS.some((o) => (j.inventory[o.id] || 0) > 0) || (it.rarity === 'rare' && (j.inventory.sigil_shard || 0) > 0 && (j.inventory.tidestone || 0) > 0)) && (
            // Crafting (SPEC2 §7.1-7.2): orbs the player holds, and the never-worse sigil reroll per affix on a rare item
            <div className="chr-d-craft">
              {ORBS.filter((o) => (j.inventory[o.id] || 0) > 0).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className="chr-btn b-btn sm"
                  title={o.name}
                  onClick={() => {
                    const r = applyOrb(j, it.uid, o.id, Math.random)
                    if (r.ok) done(`${o.name} · ${itemName(it)}`)
                    else note(r.reason ?? 'Cannot craft')
                  }}
                >
                  {o.name.replace(/^Orb of /, '')} ×{j.inventory[o.id]}
                </button>
              ))}
              {it.rarity === 'rare' &&
                (j.inventory.sigil_shard || 0) > 0 &&
                (j.inventory.tidestone || 0) > 0 &&
                it.affixes.map((a) => (
                  <button
                    key={a.family}
                    type="button"
                    className="chr-btn b-btn sm"
                    title="Sigil reroll: keeps the better value · 1 sigil shard + 1 tidestone"
                    onClick={() => {
                      const r = applySigil(j, it.uid, a.family, Math.random)
                      if (r.ok) done(`Sigil · ${affixName(a.family)}`)
                      else note(r.reason ?? 'Cannot craft')
                    }}
                  >
                    Sigil · {affixName(a.family)}
                  </button>
                ))}
            </div>
          )}
        </>
      )
    }
    if (selStack) {
      const id = selStack,
        h = heal(id)
      return (
        <>
          <div className="chr-d-line">
            <b>{stackName(id)}</b>
            <span className="chr-meta">
              {stackKind(id)} · Held {j.inventory[id]}
            </span>
          </div>
          <div className="chr-d-actions">
            <span className="chr-desc">{describe(id)}</span>
            {h ? (
              <button type="button" className="chr-btn b-btn pri" disabled={h > 0 ? j.hp >= maxHp(j) : j.spirit >= maxSpirit(j)} onClick={() => eat(id)}>
                Consume
              </button>
            ) : null}
          </div>
        </>
      )
    }
    return <div className="chr-d-line chr-meta chr-d-empty">Select an item. Double-click or Enter to {cat === 'gear' ? 'equip' : 'use'} it.</div>
  }

  const modal = inspect || sheet || (!!forge && !!gearOf(forge))
  useEffect(() => {
    if (modal) return
    opener.current?.focus()
    opener.current = null
  }, [modal])
  // F locks the selected piece (the ledger's favourite), / jumps to search; neither fires while typing or behind a dialog.
  useEffect(() => {
    if (modal) return
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input,textarea,select')) return
      if (e.key === '/' && view === 'bag') {
        e.preventDefault()
        searchBox.current?.focus()
      } else if ((e.key === 'f' || e.key === 'F') && selGear) {
        toggleLock(j, selGear.uid)
        setConfirm('')
        done()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [modal, view, selGear, j, done])
  const detailCard = (slim: boolean) => (
    <div className={'chr-detail' + (slim ? ' slim' : '') + (selGear || selStack ? ' has' : '')} aria-label="Selected item" role="region">
      {detail(slim)}
    </div>
  )
  const card = hover && !drag && !inspect && !forge && !sheet ? hover : null,
    cardGear = card ? gearOf(card.key) : undefined
  const cardSlot = cardGear && !wornSlotOf(cardGear.uid) && isRing(baseSlot(cardGear)) && slotSel && isRing(slotSel) ? slotSel : undefined

  const gridbox = (
    <div
      className={'chr-gridbox' + (junkMode && cat === 'gear' ? ' junkmode' : '')}
      onDragOver={(e) => {
        if (!drag?.from) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
      }}
      onDrop={(e) => {
        if (!drag?.from) return
        e.preventDefault()
        const from = drag.from
        setDrag(null)
        unequip(from)
      }}
    >
      {slotSel === 'weapon' ? schools : <div className="chr-grid">{gridCells()}</div>}
    </div>
  )
  const openSheet = (e: MouseEvent<HTMLElement>) => openFrom(e, () => setSheet(true))
  // Luck: the legendary pity counter, shown once the Prologue band is behind
  const band = bandOf(areaLevel(j)),
    luckAt = PITY.legendary[pityGroup(band)],
    luck = Math.min(luckAt, (j.pity as { legendary?: number }).legendary ?? 0)

  return (
    <div className="chr b-skin" data-view={view} ref={root} onDragEnd={() => setDrag(null)}>
      <div className="chr-left" inert={modal}>
        <div className="chr-id">
          <span className="chr-badge" aria-label={`Level ${j.level}`}>
            {j.level}
          </span>
          <span className="chr-name">
            <b>Amana</b>
            <span>{w.name}</span>
          </span>
          <span className="chr-xp" role="progressbar" aria-label="Experience" aria-valuemin={0} aria-valuemax={xpTarget(j)} aria-valuenow={j.xp}>
            <i style={{ width: xpPct + '%' }} />
            <em>
              {j.xp} / {xpTarget(j)} xp
            </em>
          </span>
          {band !== 'P' && (
            <span
              className="chr-luck"
              role="meter"
              aria-label="Luck: legendary counter"
              aria-valuemin={0}
              aria-valuemax={luckAt}
              aria-valuenow={luck}
              aria-valuetext={`${luck} of ${luckAt}`}
              title="Rare or better drops without a legendary. At the mark, the next rare is legendary."
            >
              <em>
                Luck {luck} / {luckAt}
              </em>
              <span className="b-meter" aria-hidden="true">
                <i style={{ '--v': luck / luckAt } as CSSProperties} />
              </span>
            </span>
          )}
        </div>
        <div className="b-seg chr-views" role="group" aria-label="Screen view">
          {(
            [
              ['bag', 'Bag'],
              ['hero', 'Hero'],
            ] as const
          ).map(([id, text]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
              {text}
            </button>
          ))}
        </div>
        <div className="chr-equip" role="group" aria-label="Equipment">
          {SLOTS.map(eqRow)}
        </div>
        {view === 'bag' && <StatLedger j={j} compact done={done} note={note} onSheet={openSheet} />}
      </div>

      <div className="chr-right" inert={modal}>
        {view === 'bag' ? (
          <>
            <div className="chr-main">
              <div className="chr-top">
                <div className="chr-cats" role="group" aria-label="Item categories">
                  {CATS.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      className={'b-tab' + (cat === id ? ' on' : '')}
                      aria-pressed={cat === id}
                      aria-label={`${label}, ${id === 'gear' ? `${counts.gear} of ${STASH_MAX}` : counts[id]}`}
                      onClick={() => {
                        setCat(id)
                        setSlotSel(null)
                        setSel('')
                        setConfirm('')
                      }}
                    >
                      <Icon />
                      <span>{label}</span>
                      <em>{id === 'gear' ? `${counts.gear} / ${STASH_MAX}` : counts[id]}</em>
                    </button>
                  ))}
                </div>
                <label className="chr-search">
                  <Search aria-hidden />
                  <input
                    ref={searchBox}
                    type="search"
                    value={query}
                    placeholder="Search  /"
                    aria-label="Search items"
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Escape' && query && (e.stopPropagation(), setQuery(''))}
                  />
                </label>
              </div>
              {cat === 'gear' && (
                <div className="chr-tools">
                  <div className="chr-chips" role="group" aria-label="Filter by slot">
                    {chip('all')}
                    {CHIPS.map(chip)}
                  </div>
                  <button type="button" className="chr-btn b-btn" onClick={() => setSort(SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length])}>
                    <ArrowDownWideNarrow />
                    {SORT_LABEL[sort]}
                  </button>
                  <button type="button" className="chr-btn b-btn" aria-pressed={junkMode} title="A click marks or unmarks junk" onClick={() => setJunkMode(!junkMode)}>
                    <Trash2 />
                    Junk mode
                  </button>
                  <button
                    type="button"
                    className="chr-btn b-btn"
                    disabled={!junkCount}
                    onBlur={() => setConfirm((c) => (c === 'junk' ? '' : c))}
                    onClick={() => {
                      if (confirm !== 'junk') return setConfirm('junk')
                      setConfirm('')
                      const r = salvageJunk(j)
                      done(`Salvaged ${r.count} · +${r.tidestones} tidestones`)
                    }}
                  >
                    {confirm === 'junk' ? `Salvage ${junkCount}? Confirm` : `Salvage junk (${junkCount})`}
                  </button>
                </div>
              )}
              {gridbox}
            </div>
            {detailCard(short)}
          </>
        ) : (
          <div className="chr-hero-view">
            <div className="chr-hero">
              <HeroDoll equipped={preview} weapon={previewWeapon} className="chr-herocanvas" />
              {tryOn && <span className="chr-try">Preview</span>}
            </div>
            <div className="chr-hero-side">
              <StatLedger j={j} done={done} note={note} onSheet={openSheet} />
              {detailCard(true)}
            </div>
          </div>
        )}
      </div>
      <div className="chr-foot b-foot" role="group" aria-label="Key hints">
        <span><kbd className="b-key">Double-click</kbd> equip</span>
        <span><kbd className="b-key">Right-click</kbd> actions</span>
        <span><kbd className="b-key">F</kbd> lock</span>
        <span><kbd className="b-key">/</kbd> search</span>
        <span><kbd className="b-key">Alt</kbd> tiers</span>
        <span><kbd className="b-key">Esc</kbd> back</span>
      </div>

      {card && cardGear && (
        <Floating anchor={card.el} root={root} k={card.key}>
          <ItemTooltipCard item={cardGear} j={j} equipped={!!wornSlotOf(cardGear.uid)} slot={cardSlot} />
        </Floating>
      )}
      {card && !cardGear && (j.inventory[card.key] || 0) > 0 && (
        <Floating anchor={card.el} root={root} k={card.key}>
          <div className="chr-stacktip">
            <h3>{stackName(card.key)}</h3>
            <span>
              {stackKind(card.key)} · Held {j.inventory[card.key]}
            </span>
            <p>{describe(card.key)}</p>
          </div>
        </Floating>
      )}
      {inspect && selGear && (
        <InspectPop item={selGear} height={short ? 190 : 300} onClose={closeInspect} />
      )}
      {forge && gearOf(forge) && <ForgeBench j={j} uid={forge} onChange={() => done()} onClose={closeForge} />}
      {sheet && <StatSheet j={j} onChange={() => done()} onClose={closeSheet} />}
    </div>
  )
}

// The gear vault of the storage panel: two bags side by side; a piece moves with its button or a double-click.
// Mockup B stash: the bag on the left, the vault as a 10 x 5 grid behind page tabs, the selected piece on the right.
// shortcut: the vault is one list (GEAR_VAULT_MAX), cut here into pages of 50 in rarity order and named I, II, III; the items lane's
// four named stash tabs replace this when they land. Shift-click, double-click and right-click all move a piece across.
const VAULT_PAGE = 50
const PAGE_NAME = ['I', 'II', 'III', 'IV']
export function GearVault({ j, done, note }: Pick<Props, 'j' | 'done' | 'note'>) {
  const [sel, setSel] = useState(''),
    [page, setPage] = useState(0)
  const wide = useSyncExternalStore(subscribeWide, () => matchMedia(WIDE).matches, () => false)
  const fj = j as ForgeJourney,
    vault = fj.gearVault ?? [],
    order = (list: ItemInstance[]) =>
      [...list].sort((a, b) => RARITIES_ORDER.indexOf(b.rarity) - RARITIES_ORDER.indexOf(a.rarity) || itemPower(b) - itemPower(a))
  const inVault = vault.find((it) => it.uid === sel),
    // with nothing picked, the pinned column shows the best stashed piece instead of an empty quarter of the screen
    it = inVault ?? j.stash.find((x) => x.uid === sel) ?? (wide ? order(j.stash)[0] : undefined),
    sorted = order(vault),
    pages = Math.ceil(GEAR_VAULT_MAX / VAULT_PAGE),
    at = Math.min(page, pages - 1)
  function move(item: ItemInstance, toVault: boolean) {
    const r = toVault ? moveToVault(fj, item.uid) : moveFromVault(fj, item.uid)
    if (!r.ok) return note(r.reason ?? 'Cannot move')
    setSel('')
    done(`${itemName(item)} ${toVault ? 'stored' : 'taken back'}`)
  }
  const tiles = (list: ItemInstance[], toVault: boolean, cells: number) => (
    <div className="chr-grid">
      {list.map((x) => (
        <ItemTile
          key={x.uid}
          item={x}
          j={j}
          selected={it?.uid === x.uid}
          onClick={(e) => (e.shiftKey ? move(x, toVault) : setSel(x.uid))}
          onDoubleClick={() => move(x, toVault)}
          onContextMenu={(e) => {
            e.preventDefault()
            move(x, toVault)
          }}
        />
      ))}
      {Array.from({ length: Math.max(0, cells - list.length) }, (_, i) => (
        <div key={'e' + i} className="chr-tile chr-empty" aria-hidden />
      ))}
    </div>
  )
  return (
    <div className="vlt b-skin">
      <section className="vlt-bag">
        <h3 className="b-eyebrow">
          <span>Stash</span>
          <span>
            {j.stash.length} / {STASH_MAX}
          </span>
        </h3>
        <div className="chr-gridbox">{tiles(order(j.stash), true, Math.ceil(Math.max(STASH_MAX, j.stash.length) / 5) * 5)}</div>
      </section>
      <section className="vlt-vault">
        <div className="vlt-tabs" role="group" aria-label="Gear vault pages">
          <h3 className="b-eyebrow">
            <span>Gear vault</span>
            <span>
              {vault.length} / {GEAR_VAULT_MAX}
            </span>
          </h3>
          {Array.from({ length: pages }, (_, i) => {
            const n = sorted.slice(i * VAULT_PAGE, (i + 1) * VAULT_PAGE).length
            return (
              <button key={i} type="button" className={'b-tab' + (i === at ? ' on' : '')} aria-pressed={i === at} aria-label={`Vault page ${PAGE_NAME[i]}, ${n}`} onClick={() => setPage(i)}>
                Page {PAGE_NAME[i]}
                <small>
                  {n}/{VAULT_PAGE}
                </small>
              </button>
            )
          })}
        </div>
        {!vault.length && <p className="chr-meta">Nothing stored yet. Shift-click or double-click a stash piece to keep it here.</p>}
        <div className="chr-gridbox">{tiles(sorted.slice(at * VAULT_PAGE, (at + 1) * VAULT_PAGE), false, VAULT_PAGE)}</div>
      </section>
      <aside className="vlt-side">
        {it ? (
          <>
            <ItemTooltipCard item={it} j={j} />
            <button type="button" className="chr-btn b-btn pri" onClick={() => move(it, !inVault)}>
              {inVault ? 'Take to stash' : 'Store in vault'}
            </button>
          </>
        ) : (
          <p className="chr-meta">Select a piece, then store it or take it back. Shift-click or double-click moves it at once.</p>
        )}
      </aside>
      <div className="b-foot vlt-foot" role="group" aria-label="Key hints">
        <span><kbd className="b-key">Shift</kbd> move</span>
        <span><kbd className="b-key">Double-click</kbd> move</span>
        <span><kbd className="b-key">Esc</kbd> back</span>
      </div>
    </div>
  )
}
