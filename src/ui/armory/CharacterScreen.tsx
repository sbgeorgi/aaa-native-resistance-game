'use client'
// The Character tab of the inventory panel (0.19 Armory), Mockup A "Cacique's Vault": the hero in an arched niche ringed by the slots, the plaque,
// vitals and stat tabs on the left; the backpack footprint grid with its tools in the middle; the pinned inspect card on the right.
// 023 pieces keep their classes; vault-a.css (scoped by data-ui-*) is the Mockup A layer.
import './character.css'
import './vault-a.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type DragEvent, type ReactNode, type RefObject } from 'react'
import {
  ArrowDownWideNarrow, Diamond, Eye, Feather, Gem, Hammer, Heart, Lock, Package, CircleDollarSign, Search, Sparkles, Trash2, Waves, Wheat, X,
} from 'lucide-react'
import { items, weapons, WEAPON_BASE_BY_INDEX } from '@/game/catalog'
import {
  AFFIX_FAMILY_BY_ID, BASE_BY_ID, ORBS, RARITIES_ORDER, RARITY_COLORS, SCHOOL_ATTR, SLOTS,
  aggregateStats, allocateAttr, applyOrb, applySigil, attrPointsLeft, baseFitsSlot, equipItem, headline, isMythic, itemPower, rarityLabel, weaponPower, salvageItem,
  salvageJunk, targetSlot, toggleJunk, unequipItem, GEAR_VAULT_MAX, moveFromVault, moveToVault, type ForgeJourney, type ItemInstance,
  type Slot,
} from '@/game/items'
import { toggleLock } from '@/game/items/craft'
import { STASH_MAX } from '@/game/items/migrate'
import { consume, equipGear, has, maxHp, maxSpirit, maxStamina, schoolWeapon, xpTarget, type Journey } from '@/game/journey'
import type { PanelProps } from '../Panels'
import { GoldDiamond, HintBar } from '../Ornaments'
import { uiAttr } from '../direction'
import { SLOT_ICON, SLOT_LABEL } from './GearSlots'
import { HeroDoll } from './HeroDoll'
import { Item3DViewer } from './Item3DViewer'
import { ItemTile, stackKind, stackName } from './ItemTile'
import { CompareCard } from './CompareCard'
import { ItemTooltipCard, STAT_LABEL, itemName } from './ItemTooltipCard'
import { ForgeBench, useDialog } from './ForgeBench'
import { StatSheet } from './StatSheet'
import { StatTabs } from './vault-stats'
import { LuckBar, luckOpen } from './LuckBar'
import { VAULT_TABS, cells, emptyCells, footprint, matchQuery, tabCap, tabSlice } from './vault-grid'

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
// `fav` has no setter in items/*: replace the item and bump gearVersion, as toggleLock does. A favorite drops its junk mark.
function toggleFav(j: Journey, uid: string) {
  const flip = ({ fav, junk, ...rest }: ItemInstance): ItemInstance => (fav ? { ...rest, ...(junk ? { junk } : {}) } : { ...rest, fav: true })
  const at = j.stash.findIndex((i) => i.uid === uid)
  if (at >= 0) j.stash[at] = flip(j.stash[at])
  else for (const slot of SLOTS) if (j.equipped[slot]?.uid === uid) j.equipped = { ...j.equipped, [slot]: flip(j.equipped[slot]!) }
  j.gearVersion++
}
const CHIPS: Slot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'legs', 'boots', 'amulet', 'ring1']
const LEFT: Slot[] = ['helm', 'chest', 'gloves', 'legs', 'boots', 'weapon']
const RIGHT: (Slot | null)[] = ['amulet', 'ring1', 'ring2', null, null, 'offhand']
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

// Search matches the name, base, rarity and affix names of a piece (highlight, never filter: the grid keeps its shape).
const affixLabel = (family: string) => {
  const f = AFFIX_FAMILY_BY_ID[family]
  return f ? (f.stat ? STAT_LABEL[f.stat] : f.label ?? family) : family
}
const itemHay = (it: ItemInstance) =>
  [itemName(it), BASE_BY_ID[it.baseId]?.name, RARITY_COLORS[it.rarity].label, rarityLabel(it), ...it.affixes.map((a) => affixLabel(a.family))].join(' ')
// "/" jumps to the search box from anywhere on the screen except a text field or an open overlay.
function useSlashSearch(input: RefObject<HTMLInputElement | null>, off: boolean) {
  useEffect(() => {
    if (off) return
    const on = (e: KeyboardEvent) => {
      const t = e.target
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return
      e.preventDefault()
      input.current?.focus()
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [input, off])
}
function SearchBox({ value, onChange, input }: { value: string; onChange: (v: string) => void; input: RefObject<HTMLInputElement | null> }) {
  return (
    <label className="chr-search">
      <Search aria-hidden />
      <input
        ref={input}
        type="search"
        value={value}
        placeholder="Search"
        aria-label="Search items"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !value) return
          e.nativeEvent.stopPropagation() // clears the search; a second Escape closes the panel
          onChange('')
        }}
      />
    </label>
  )
}
const HINTS = [['Click', 'Select'], ['Dbl-click', 'Equip'], ['F', 'Lock'], ['/', 'Search'], ['Alt', 'Tiers']] as const
const VAULT_HINTS = [['Click', 'Select'], ['Dbl-click', 'Move'], ['Shift', 'Quick move'], ['/', 'Search']] as const
type Pane = 'bag' | 'gear' | 'detail' // <= 560 px only: one section at a time
const PANES: [Pane, string][] = [['bag', 'Bag'], ['gear', 'Gear'], ['detail', 'Detail']]

type Hover = { key: string; el: HTMLElement }
type Drag = { item: ItemInstance; from: Slot | null }
type Props = { j: Journey; game: NonNullable<PanelProps['game']>; done: (msg?: string) => void; note: (message: string) => void }

// Gear can lower the maxima: the same clamps the old Equip button applied.
function clampVitals(j: Journey) {
  j.hp = Math.min(j.hp, maxHp(j))
  j.spirit = Math.min(j.spirit, maxSpirit(j))
  j.stamina = Math.min(j.stamina, maxStamina(j))
}

// A card placed beside its anchor tile and kept inside the screen root.
function Floating({ anchor, root, k, children }: { anchor: HTMLElement; root: RefObject<HTMLDivElement | null>; k: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current,
      r = root.current
    if (!el || !r) return
    el.style.zoom = ''
    const room = r.clientHeight - (r.querySelector<HTMLElement>(':scope > .a-modal-foot')?.offsetHeight ?? 0) // the hint line stays uncovered
    const fit = (room - 8) / el.getBoundingClientRect().height // a tall compare pair shrinks (never below 0.75) to stay inside it
    const z = fit < 1 ? Math.max(0.75, fit) : 1
    if (z < 1) el.style.zoom = String(z)
    const a = anchor.getBoundingClientRect(),
      // a worn piece's card goes beside the whole doll, not beside its slot, so the hero stays in view
      side = (anchor.closest('.chr-doll') ?? anchor).getBoundingClientRect(),
      b = r.getBoundingClientRect(),
      w = el.getBoundingClientRect().width,
      h = el.getBoundingClientRect().height,
      visibleW = r.clientWidth,
      visibleH = room
    // dock at the right edge (over the empty detail pane, off the doll and stats) when that clears the hovered cell or the doll, else beside it
    let left = visibleW + r.scrollLeft - w - 4
    if (left < side.right - b.left + r.scrollLeft + 8) left = side.right - b.left + r.scrollLeft + 8
    if (left + w > visibleW + r.scrollLeft - 4) left = side.left - b.left + r.scrollLeft - w - 8
    left = Math.max(r.scrollLeft + 4, Math.min(left, r.scrollLeft + visibleW - w - 4))
    const top = Math.max(r.scrollTop + 4, Math.min(a.top - b.top + r.scrollTop, r.scrollTop + visibleH - h - 4))
    el.style.left = left / z + 'px' // zoom scales left/top too
    el.style.top = top / z + 'px'
    el.style.visibility = 'visible'
  }, [anchor, root, k])
  return (
    <div ref={ref} className="chr-tip" role="tooltip" style={{ visibility: 'hidden' }}>
      {children}
    </div>
  )
}

// Phone portrait: the pinned sheet shows the tabbed Item | Equipped compare instead of the lone candidate card.
const PHONE = '(max-width: 560px)'
// Phone landscape: character.css lays the screen out as two scrolling columns, and the detail card moves to the left one.
const SHORT = '(max-height: 500px) and (orientation: landscape)'
// Phones: a floating card would cover nearly the whole screen, so the picked piece's card opens inside the detail sheet.
const DOCKED = `(max-width: 899px), ${SHORT}`
const media = (query: string) =>
  [
    (cb: () => void) => {
      const m = matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => matchMedia(query).matches,
    () => false,
  ] as const
const SHORT_STORE = media(SHORT),
  DOCKED_STORE = media(DOCKED),
  PHONE_STORE = media(PHONE)

// The inspect popup: a modal dialog that takes focus on open and closes on Escape (shared with the forge bench and the stat sheet).
function InspectPop({ item, height, onClose }: { item: ItemInstance; height: number; onClose: () => void }) {
  const ref = useDialog(onClose)
  return (
    <div className="chr-pop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={`Inspect ${itemName(item)}`} tabIndex={-1} ref={ref}>
        <Item3DViewer item={item} height={height} />
        <button type="button" className="chr-btn" onClick={onClose}>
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
    [query, setQuery] = useState(''),
    [pane, setPane] = useState<Pane>('gear')
  const root = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null),
    s = game.sim
  // Stable closers: the overlays refocus themselves whenever their onClose changes.
  const closeForge = useCallback(() => setForge(''), []),
    closeSheet = useCallback(() => setSheet(false), []),
    closeInspect = useCallback(() => setInspect(false), [])
  const short = useSyncExternalStore(...SHORT_STORE),
    docked = useSyncExternalStore(...DOCKED_STORE),
    phone = useSyncExternalStore(...PHONE_STORE)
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
    setPane('bag')
  }
  function favorite(uid: string) {
    toggleLock(j, uid)
    setConfirm('')
    done()
  }
  const junk = (it: ItemInstance) => {
    const r = toggleJunk(j, it.uid)
    if (!r.ok) return note(r.reason ?? 'Cannot mark')
    done()
  }

  // ---- hover and drag plumbing ----
  const hoverProps = (key: string) => ({
    onMouseEnter: (e: { currentTarget: HTMLElement }) => setHover({ key, el: e.currentTarget }),
    onMouseLeave: () => setHover(null),
    onFocus: (e: { currentTarget: HTMLElement }) => setHover({ key, el: e.currentTarget }),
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
  const q = query.trim(),
    found = (text: string) => (q ? (matchQuery(text, q) ? { hit: true } : { dim: true }) : {})
  const gearTile = (it: ItemInstance, slot: Slot | null) => (
    <ItemTile
      key={it.uid}
      item={it}
      j={j}
      worn={!!slot}
      selected={sel === it.uid}
      grid={!slot}
      {...found(itemHay(it))}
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
  const slotCell = (slot: Slot) => {
    const it = j.equipped[slot],
      Icon = SLOT_ICON[slot],
      fit = fitsDrop(slot)
    return (
      <div
        key={slot}
        className={'chr-slot' + (slotSel === slot ? ' on' : '') + (drag ? (fit ? ' fit' : ' nofit') : '')}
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
      >
        {it ? (
          gearTile(it, slot)
        ) : (
          <button
            type="button"
            className={'chr-tile chr-slotempty a-well' + (slotSel === slot ? ' on' : '')}
            aria-label={`${slotName(slot)}: empty`}
            onClick={() => pickSlot(slot)}
          >
            <Icon />
            <span className="chr-slotname">{SLOT_LABEL[slot]}</span>
          </button>
        )}
      </div>
    )
  }
  const spacer = (k: string) => <div key={k} className="chr-slot chr-gap" aria-hidden />

  const w = weapons[j.weapon],
    head = headline(aggregateStats(j).stats, weaponPower(j.equipped.weapon, j.weapon), maxHp(j)),
    points = attrPointsLeft(j),
    main = SCHOOL_ATTR[j.weapon],
    xpPct = Math.min(100, Math.round((j.xp / Math.max(1, xpTarget(j))) * 100))

  const chip = (id: 'all' | Slot) => {
    const Icon = id === 'all' ? null : SLOT_ICON[id],
      label = id === 'all' ? 'All' : SLOT_LABEL[id]
    return (
      <button
        key={id}
        type="button"
        className="chr-chip"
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
    // wells used by the pieces (a chest takes 2x3); the empty wells after them fill whole rows
    const area = cat === 'gear' ? gearList.reduce((n, it) => n + cells(footprint(baseSlot(it), BASE_BY_ID[it.baseId]?.family)), 0) : stackList.length
    const out: ReactNode[] =
      cat === 'gear'
        ? gearList.map((it) => gearTile(it, null))
        : stackList.map((id) => (
            <ItemTile
              key={id}
              stack={{ id, count: j.inventory[id] }}
              selected={sel === id}
              {...found(stackName(id) + ' ' + stackKind(id))}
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
    for (let i = 0, n = emptyCells(area, 10, 6); i < n; i++) out.push(<div key={'e' + i} className="chr-tile chr-empty a-well" aria-hidden />)
    return out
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
              <em>{!has(j, sc.requires) ? sc.hint : locked ? `Needs level ${req}` : sc.school + '  ·  ' + Math.round(weaponPower(schoolWeapon(j, n), n)) + ' power'}</em>
            </span>
            {locked ? <Lock /> : j.weapon === n ? <GoldDiamond /> : <span>School</span>}
          </button>
        )
      })}
    </div>
  )

  const affixName = affixLabel
  const detail = () => {
    if (selGear) {
      const it = selGear,
        c = RARITY_COLORS[it.rarity],
        base = BASE_BY_ID[it.baseId],
        why = selSlot ? '' : lockOf(it),
        ringTo = !selSlot && isRing(baseSlot(it)) && slotSel && isRing(slotSel) ? slotSel : null
      return (
        <>
          <div className="chr-d-line">
            <b style={{ color: c.hex }}>{itemName(it)}</b>
            <span className="chr-meta">
              {rarityLabel(it)} · iLvl {it.ilvl} · Req {base?.reqLevel ?? 1}
              {selSlot ? ' · worn' : ''}
            </span>
          </div>
          <div className="chr-pincard">
            {phone && !selSlot ? (
              <CompareCard item={it} j={j} slot={ringTo ?? undefined} hints={[]} />
            ) : (
              <ItemTooltipCard item={it} j={j} equipped={!!selSlot} slot={ringTo ?? undefined} hints={[]} />
            )}
          </div>
          <div className="chr-d-actions">
            {selSlot ? (
              <button type="button" className="chr-btn" disabled={selSlot === 'weapon'} title={selSlot === 'weapon' ? 'Equip another weapon to swap' : undefined} onClick={() => unequip(selSlot)}>
                Unequip
              </button>
            ) : (
              <button type="button" className="chr-btn pri" disabled={!!why} title={why || undefined} onClick={() => equip(it)}>
                {why || (ringTo ? `Equip · ${slotName(ringTo)}` : 'Equip')}
              </button>
            )}
            <button
              type="button"
              className="chr-btn"
              aria-pressed={!!it.locked}
              title="Lock (F): a locked item cannot be salvaged or annulled"
              onClick={() => favorite(it.uid)}
            >
              <Lock />
              {it.locked ? 'Locked' : 'Lock'}
            </button>
            <button
              type="button"
              className="chr-btn"
              aria-pressed={!!it.fav}
              title="Favorite: the loot filter and auto-salvage never take it"
              onClick={() => {
                toggleFav(j, it.uid)
                done()
              }}
            >
              <Heart />
              Favorite
            </button>
            {!selSlot && (
              <button type="button" className="chr-btn" aria-pressed={!!it.junk} title="Mark for bulk salvage" onClick={() => junk(it)}>
                <Trash2 />
                Junk
              </button>
            )}
            {!selSlot && (
              <button
                type="button"
                className="chr-btn"
                disabled={!!it.locked}
                title={it.locked ? 'Unlock to salvage' : undefined}
                onClick={() => {
                  // Legendary, set, unique and ancestral items ask twice: salvage cannot be undone
                  if (PRECIOUS.includes(it.rarity) && confirm !== it.uid) return setConfirm(it.uid)
                  setConfirm('')
                  const r = salvageItem(j, it.uid)
                  if (r) {
                    setSel('')
                    const extra = Object.entries(r.bonus).map(([id, n]) => `, +${n} ${stackName(id)}`).join('')
                    done(`Salvaged · +${r.tidestones} tidestones${extra}`)
                  }
                }}
              >
                {confirm === it.uid ? `Destroy ${isMythic(it) ? 'mythic' : it.rarity}? Confirm` : 'Salvage'}
              </button>
            )}
            <button type="button" className="chr-btn" onClick={(e) => openFrom(e, () => setForge(it.uid))}>
              <Hammer />
              Forge
            </button>
            <button type="button" className="chr-btn" onClick={(e) => openFrom(e, () => setInspect(true))}>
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
                  className="chr-btn sm"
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
                    className="chr-btn sm"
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
              <button type="button" className="chr-btn pri" disabled={h > 0 ? j.hp >= maxHp(j) : j.spirit >= maxSpirit(j)} onClick={() => eat(id)}>
                Consume
              </button>
            ) : null}
          </div>
        </>
      )
    }
    return (
      <>
        {j.equipped.weapon && (
          <div className="chr-worn">
            <ItemTooltipCard item={j.equipped.weapon} j={j} equipped hints={[]} />
          </div>
        )}
        <div className="chr-d-line chr-meta">Select an item. Double-click or Enter to {cat === 'gear' ? 'equip' : 'use'} it.</div>
      </>
    )
  }

  const modal = inspect || sheet || (!!forge && !!gearOf(forge))
  useSlashSearch(search, modal)
  // F favorites (locks) the piece under the pointer, else the selected one: the same toggle as the Lock button
  const favUid = (hover ? gearOf(hover.key)?.uid : undefined) ?? selGear?.uid
  useEffect(() => {
    if (modal || !favUid) return
    const on = (e: KeyboardEvent) => {
      const t = e.target
      if (e.key.toLowerCase() !== 'f' || e.ctrlKey || e.metaKey || e.altKey || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return
      e.preventDefault()
      toggleLock(j, favUid)
      done()
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [modal, favUid, j, done])
  useEffect(() => {
    if (modal) return
    opener.current?.focus()
    opener.current = null
  }, [modal])
  const detailCard = (
    <div className={'chr-detail' + (selGear || selStack ? '' : ' empty')}>
      {(selGear || selStack) && (
        <button type="button" className="chr-x" aria-label="Close details" onClick={() => setSel('')}>
          <X />
        </button>
      )}
      {detail()}
    </div>
  )
  // the pinned card already shows the selected piece: the floating card is for the others
  const card = hover && hover.key !== sel && !drag && !inspect && !forge && !sheet ? hover : null,
    cardGear = card ? gearOf(card.key) : undefined
  const cardSlot = cardGear && !wornSlotOf(cardGear.uid) && isRing(baseSlot(cardGear)) && slotSel && isRing(slotSel) ? slotSel : undefined

  return (
    <div
      className="chr"
      ref={root}
      data-pane={pane}
      {...uiAttr('inventory')}
      onDragEnd={() => setDrag(null)}
    >
      <div className="chr-panes" role="group" aria-label="Screen section" inert={modal}>
        {PANES.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={pane === id} onClick={() => setPane(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="chr-left" inert={modal} {...uiAttr('character')}>
        {short && detailCard}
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
        </div>
        <div className="chr-vitals" role="group" aria-label="Vitals">
          {(
            [
              ['life', 'Life', j.hp, maxHp(j)],
              ['spirit', 'Spirit', j.spirit, maxSpirit(j)],
              ['stamina', 'Stamina', j.stamina, maxStamina(j)],
            ] as const
          ).map(([k, label, v, max]) => (
            <span key={k} className={'chr-vit ' + k} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(v)}>
              <i style={{ width: Math.min(100, (v / Math.max(1, max)) * 100) + '%' }} />
              <em>
                <small>{label} </small>{Math.round(v)} / {Math.round(max)}
              </em>
            </span>
          ))}
        </div>
        <div className="chr-head">
          {(
            [
              ['Offence', head.attack],
              ['Armor', head.armor],
            ] as const
          ).map(([label, v]) => (
            <div key={label}>
              <strong>{v.toLocaleString('en-US')}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="chr-doll">
          <div className="chr-col">{LEFT.map(slotCell)}</div>
          <div className="chr-hero">
            <HeroDoll equipped={preview} weapon={previewWeapon} className="chr-herocanvas" />
            {tryOn && <span className="chr-try">Preview</span>}
          </div>
          <div className="chr-col">{RIGHT.map((sl, i) => (sl ? slotCell(sl) : spacer('g' + i)))}</div>
        </div>
        <StatTabs
          j={j}
          main={main}
          points={points}
          onAdd={(k) => {
            const r = allocateAttr(j, k)
            if (!r.ok) return note(r.reason ?? 'Cannot allocate')
            done()
          }}
        />
        <button type="button" className="chr-btn chr-sheet" onClick={(e) => openFrom(e, () => setSheet(true))}>
          <Sparkles />
          Stats &amp; Materials
        </button>
      </div>

      <div className="chr-right" inert={modal}>
        <div className="chr-mid">
        <div className="chr-cats" role="group" aria-label="Item categories">
          {CATS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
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
        {cat === 'gear' && (
          <div className="chr-tools">
            <div className="chr-chips" role="group" aria-label="Filter by slot">
              {chip('all')}
              {CHIPS.map(chip)}
            </div>
            <SearchBox value={query} onChange={setQuery} input={search} />
            <button type="button" className="chr-btn" onClick={() => setSort(SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length])}>
              <ArrowDownWideNarrow />
              {SORT_LABEL[sort]}
            </button>
            <button type="button" className="chr-btn" aria-pressed={junkMode} title="A click marks or unmarks junk" onClick={() => setJunkMode(!junkMode)}>
              <Trash2 />
              Junk mode
            </button>
            <button
              type="button"
              className="chr-btn"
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
        <div className="chr-foot" role="group" aria-label="Pouch">
          <span title="Guanín" aria-label={`${j.gold} guanín`}>
            <CircleDollarSign />
            {j.gold}
          </span>
          <span title="Sunstones" aria-label={`${j.stones} sunstones`}>
            <Gem />
            {j.stones}
          </span>
          <span title="Tidestones" aria-label={`${j.inventory.tidestone || 0} tidestones`}>
            <Waves />
            {j.inventory.tidestone || 0}
          </span>
          <span title="Tide prisms" aria-label={`${j.inventory.prism || 0} prisms`}>
            <Diamond />
            {j.inventory.prism || 0}
          </span>
          {/* locked luck is one note on the pouch line; open luck gets its own row of bars */}
          {!luckOpen(j) && <LuckBar j={j} />}
        </div>
        {luckOpen(j) && <LuckBar j={j} />}
        </div>
        {!short && <div className="chr-pin">{detailCard}</div>}
      </div>

      {card && cardGear && !docked && (
        <Floating anchor={card.el} root={root} k={card.key}>
          {wornSlotOf(cardGear.uid) ? (
            <ItemTooltipCard item={cardGear} j={j} equipped slot={cardSlot} hints={[]} />
          ) : (
            <CompareCard item={cardGear} j={j} slot={cardSlot} hints={[]} />
          )}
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
      <HintBar hints={HINTS} />
    </div>
  )
}

// The gear vault of the storage panel (Mockup A "stash"): four named vault tabs, the backpack beside them, the pinned card on the right.
// A piece moves with its button, a double-click, a right-click or a Shift-click. The vault is one list shown in four slices of GEAR_VAULT_MAX / 4.
export function GearVault({ j, done, note }: Pick<Props, 'j' | 'done' | 'note'>) {
  const [sel, setSel] = useState(''),
    [tab, setTab] = useState(0),
    [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  useSlashSearch(search, false)
  const fj = j as ForgeJourney,
    vault = fj.gearVault ?? [],
    cap = tabCap(GEAR_VAULT_MAX),
    order = (list: ItemInstance[]) =>
      [...list].sort((a, b) => RARITIES_ORDER.indexOf(b.rarity) - RARITIES_ORDER.indexOf(a.rarity) || itemPower(b) - itemPower(a))
  const inVault = vault.find((it) => it.uid === sel),
    it = inVault ?? j.stash.find((x) => x.uid === sel),
    q = query.trim()
  function move(item: ItemInstance, toVault: boolean) {
    const r = toVault ? moveToVault(fj, item.uid) : moveFromVault(fj, item.uid)
    if (!r.ok) return note(r.reason ?? 'Cannot move')
    setSel('')
    done(`${itemName(item)} ${toVault ? 'stored' : 'taken back'}`)
  }
  const tile = (x: ItemInstance, toVault: boolean) => (
    <ItemTile
      key={x.uid}
      item={x}
      j={j}
      selected={sel === x.uid}
      {...(q ? (matchQuery(itemHay(x), q) ? { hit: true } : { dim: true }) : {})}
      onClick={(e) => (e.shiftKey ? move(x, toVault) : setSel(x.uid))}
      onDoubleClick={() => move(x, toVault)}
      onContextMenu={(e) => {
        e.preventDefault()
        move(x, toVault)
      }}
    />
  )
  const empties = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => <div key={'e' + i} className="chr-tile chr-empty a-well" aria-hidden />)
  const shown = tabSlice(vault, tab, GEAR_VAULT_MAX),
    bag = order(j.stash)
  return (
    <div className="vlt" {...uiAttr('stash')}>
      <div className="vlt-tools">
        <SearchBox value={query} onChange={setQuery} input={search} />
      </div>
      <section className="vlt-vault">
        <div className="vlt-tabs" role="group" aria-label="Gear vault tabs">
          {VAULT_TABS.map((name, n) => (
            <button key={name} type="button" aria-pressed={tab === n} aria-label={`${name}, ${tabSlice(vault, n, GEAR_VAULT_MAX).length} of ${cap}`} onClick={() => setTab(n)}>
              <span>{name}</span>
              <em>
                {tabSlice(vault, n, GEAR_VAULT_MAX).length} / {cap}
              </em>
            </button>
          ))}
        </div>
        <div className="chr-gridbox">
          <div className="chr-grid" style={{ '--cols': cap > 30 ? 10 : 6 } as CSSProperties}>
            {shown.map((x) => tile(x, false))}
            {empties(cap - shown.length)}
          </div>
        </div>
      </section>
      <section className="vlt-bag">
        <h3>
          <span>Stash</span>
          <span>
            {j.stash.length} / {STASH_MAX}
          </span>
        </h3>
        <div className="chr-gridbox">
          <div className="chr-grid" style={{ '--cols': 8 } as CSSProperties}>
            {bag.map((x) => tile(x, true))}
            {empties(Math.min(STASH_MAX, 64) - bag.length)}
          </div>
        </div>
      </section>
      <aside className={'vlt-side' + (it ? '' : ' empty')}>
        {it ? (
          <>
            <button type="button" className="chr-x" aria-label="Close details" onClick={() => setSel('')}>
              <X />
            </button>
            <div className="chr-pincard">
              <ItemTooltipCard item={it} j={j} equipped hints={[]} />
            </div>
            <button type="button" className="chr-btn pri" onClick={() => move(it, !inVault)}>
              {inVault ? 'Take to stash' : 'Store in vault'}
            </button>
          </>
        ) : (
          <>
            <p className="chr-meta">Select a piece, then store it or take it back. Double-click moves it at once.</p>
            {j.equipped.weapon && (
              <div className="chr-worn">
                <ItemTooltipCard item={j.equipped.weapon} j={j} equipped hints={[]} />
              </div>
            )}
          </>
        )}
      </aside>
      <HintBar hints={VAULT_HINTS} />
    </div>
  )
}
