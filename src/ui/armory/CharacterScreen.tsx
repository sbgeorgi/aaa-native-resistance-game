'use client'
// The Character tab of the inventory panel (0.19 Armory): the hero wearing the gear in the middle, slots around, headline stats
// and attributes on the left; category tabs, tools, the item grid and a detail strip on the right.
import './character.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type DragEvent, type ReactNode, type RefObject } from 'react'
import {
  ArrowDownWideNarrow, ArrowUpFromLine, ChevronLeft, ChevronRight, Diamond, Eye, Feather, Gem, Hammer, Heart, HeartPulse, Lock, Package, Plus, CircleDollarSign, Shield, Sparkles, Swords, Trash2, Waves,
  Wheat, X,
} from 'lucide-react'
import { items, weapons, WEAPON_BASE_BY_INDEX } from '@/game/catalog'
import {
  AFFIX_FAMILY_BY_ID, ATTR_KEYS, ATTR_LABEL, BASE_BY_ID, ORBS, RARITIES_ORDER, RARITY_COLORS, SCHOOL_ATTR, SLOTS, STAT_HELP,
  aggregateStats, allocateAttr, applyOrb, applySigil, attrPointsLeft, baseFitsSlot, compareItemWithEquipped, equipItem, isMythic, itemPower, rarityLabel, statText, weaponPower, salvageItem,
  salvageJunk, targetSlot, toggleJunk, unequipItem, GEAR_VAULT_MAX, moveFromVault, moveToVault, type ForgeJourney, type ItemInstance,
  type Slot,
} from '@/game/items'
import { toggleLock } from '@/game/items/craft'
import { STASH_MAX } from '@/game/items/migrate'
import { consume, equipGear, has, maxHp, maxSpirit, maxStamina, schoolWeapon, xpTarget, type Journey } from '@/game/journey'
import type { PanelProps } from '../Panels'
import { GoldDiamond } from '../Ornaments'
import { SLOT_ICON, SLOT_LABEL } from './GearSlots'
import { HeroDoll } from './HeroDoll'
import { Item3DViewer } from './Item3DViewer'
import { ItemTile, stackKind, stackName } from './ItemTile'
import { ItemTooltipCard, STAT_LABEL, itemName } from './ItemTooltipCard'
import { ItemIcon } from './ItemIcon'
import { ForgeBench, useDialog } from './ForgeBench'
import { StatSheet } from './StatSheet'
import { KeyPick, SLOT_KEYS } from './KeyPick'
import { barable, belowRare, bestGear, rate, withItem } from './bag'
import { CHARMS, type CharmId } from '@/game/satchel'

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
const LOOT = ['all', 'magic', 'rare'] as const
const LOOT_LABEL = { all: 'Pick up all', magic: 'Pick up magic+', rare: 'Pick up rare+' }
const CHIPS: Slot[] = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'legs', 'boots', 'amulet', 'ring1']
const LEFT: Slot[] = ['helm', 'chest', 'gloves', 'legs', 'boots', 'weapon']
const RIGHT: (Slot | null)[] = ['amulet', 'ring1', 'ring2', null, null, 'offhand']
const PRECIOUS = ['legendary', 'set', 'unique', 'ancestral'] // these ask twice before Salvage
const KEY_HINTS = [
  ['E', 'equip'], ['F', 'lock'], ['X', 'junk'], ['Z', 'salvage'], ['Shift', 'click junk'], ['Ctrl', 'click lock'], ['Alt', 'roll ranges'],
] as const
const SEEN_KEY = 'tideborn.seenGear'
// The piece engraved into an empty slot: the first base that fits it
const ghostOf = (slot: Slot) => ({ baseId: Object.values(BASE_BY_ID).find((b) => baseFitsSlot(b, slot))?.id ?? '', rarity: 'normal' }) as ItemInstance
const HEAD = [
  ['damage', 'Damage', Swords],
  ['toughness', 'Toughness', HeartPulse],
  ['armor', 'Armor', Shield],
  ['life', 'Life', Heart],
] as const
const isRing = (s: Slot) => s === 'ring1' || s === 'ring2'
const slotName = (s: Slot) => SLOT_LABEL[s] + (isRing(s) ? ' ' + s.slice(4) : '')
const catOf = (id: string): Cat => {
  const k = stackKind(id)
  return k === 'Gem' || k === 'Glyph' ? 'socket' : k === 'Material' || k === 'Manual' ? 'material' : 'supply'
}
const heal = (id: string) => items[id]?.heal
const describe = (id: string) => {
  const k = stackKind(id),
    h = heal(id),
    charm = CHARMS[id as CharmId]
  if (charm) return `${charm.text} Ready again after ${charm.cd} s.`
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

// A card placed beside its anchor tile and kept inside the screen root.
function Floating({ anchor, root, k, children }: { anchor: HTMLElement; root: RefObject<HTMLDivElement | null>; k: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current,
      r = root.current
    if (!el || !r) return
    // a card taller than the screen lays its body out in two columns
    el.classList.remove('wide')
    if (el.offsetHeight > r.clientHeight - 8) el.classList.add('wide')
    const a = anchor.getBoundingClientRect(),
      // a worn piece's card goes beside the whole doll, not beside its slot, so the hero stays in view
      side = (anchor.closest('.chr-doll') ?? anchor).getBoundingClientRect(),
      b = r.getBoundingClientRect(),
      w = el.offsetWidth,
      h = el.offsetHeight,
      z = b.width / r.offsetWidth || 1, // big screens zoom the panel: rects are in screen pixels, styles are not
      visibleW = r.clientWidth,
      visibleH = r.clientHeight
    let left = (side.right - b.left) / z + r.scrollLeft + 8
    if (left + w > visibleW + r.scrollLeft - 4) left = (side.left - b.left) / z + r.scrollLeft - w - 8
    left = Math.max(r.scrollLeft + 4, Math.min(left, r.scrollLeft + visibleW - w - 4))
    const top = Math.max(r.scrollTop + 4, Math.min((a.top - b.top) / z + r.scrollTop, r.scrollTop + visibleH - h - 4))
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

const SHORT = '(max-height: 500px) and (orientation: landscape)'
// Phones: everything is on one screen without scrolling (end of skin-char.css). The bag turns pages, and a tapped piece opens its card.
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
const CELL_GAP = 4 // --gap of the phone layout
const SHORT_STORE = media(SHORT),
  DOCKED_STORE = media(DOCKED)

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
    [full, setFull] = useState(false), // phones: the picked piece shows its whole card, not just the preview
    [slotSel, setSlotSel] = useState<Slot | null>(null), // the doll slot picked: ring target, and the weapon school list
    [confirm, setConfirm] = useState(''), // uid awaiting a second Salvage click, or 'junk'
    [hover, setHover] = useState<Hover | null>(null),
    [drag, setDrag] = useState<Drag | null>(null),
    [inspect, setInspect] = useState(false),
    [forge, setForge] = useState(''),
    [sheet, setSheet] = useState(false),
    [flash, setFlash] = useState<string[]>([]), // pieces just put on
    // shortcut: looked-at gear is kept per browser, not in the save; move it into the journey if saves ever sync between devices
    [seen, setSeen] = useState<Set<string>>(() => {
      let kept: string[] = []
      try { kept = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') } catch {} // storage blocked or damaged: all gear counts as seen
      const old = new Set<string>(Array.isArray(kept) ? kept : []),
        ids = j.stash.map((it) => it.uid)
      // nothing in common with this journey (first visit, another save): none of its gear counts as new
      const known = [...ids, ...Object.values(j.equipped).map((it) => it?.uid ?? '')].some((id) => old.has(id))
      return known ? old : new Set([...old, ...ids])
    })
  useEffect(() => {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-500))) } catch {}
  }, [seen])
  const see = (uid: string) => setSeen((old) => (old.has(uid) ? old : new Set(old).add(uid)))
  const root = useRef<HTMLDivElement>(null),
    s = game.sim
  // Stable closers: the overlays refocus themselves whenever their onClose changes.
  const closeForge = useCallback(() => setForge(''), []),
    closeSheet = useCallback(() => setSheet(false), []),
    closeInspect = useCallback(() => setInspect(false), [])
  const short = useSyncExternalStore(...SHORT_STORE),
    docked = useSyncExternalStore(...DOCKED_STORE)
  // Phones: how many cells the bag's box holds, and the page it shows. Another category, filter or order starts at its first page.
  const box = useRef<HTMLDivElement>(null),
    [room, setRoom] = useState({ cols: 6, rows: 3 }),
    [turned, setTurned] = useState({ of: '', page: 0 })
  useLayoutEffect(() => {
    const el = box.current
    if (!docked || !el) return
    const ro = new ResizeObserver(() => {
      const c = getComputedStyle(el),
        w = el.clientWidth - parseFloat(c.paddingLeft) * 2 + CELL_GAP,
        h = el.clientHeight - parseFloat(c.paddingTop) * 2 + CELL_GAP,
        cols = Math.max(1, Math.floor(w / (50 + CELL_GAP))),
        rows = Math.max(1, Math.min(Math.round((h * cols) / w), Math.floor(h / (44 + CELL_GAP))))
      setRoom((old) => (old.cols === cols && old.rows === rows ? old : { cols, rows }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [docked])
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
  const junkCount = j.stash.filter((it) => it.junk && !it.locked).length,
    lesser = belowRare(j),
    loot = j.lootFilter ?? 'all'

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
    setFlash([it.uid])
    setHover(null) // the tile under the pointer moves away
    done(itemName(it) + ' equipped')
  }
  function unequip(slot: Slot) {
    const it = j.equipped[slot]
    const r = unequipItem(j, slot)
    if (!r.ok) return note(r.reason ?? 'Cannot unequip')
    clampVitals(j)
    setSlotSel(null)
    setHover(null)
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
    setSlotSel(slot === 'weapon' && ((docked && it) || slotSel === slot) ? null : slot) // phones: the schools open from the weapon's card
    setCat('gear')
    setFilter(isRing(slot) ? 'ring1' : slot)
  }
  const junk = (it: ItemInstance) => {
    const r = toggleJunk(j, it.uid)
    if (!r.ok) return note(r.reason ?? 'Cannot mark')
    done()
  }
  const lock = (it: ItemInstance) => {
    toggleLock(j, it.uid)
    setConfirm('')
    done()
  }
  function salvage(it: ItemInstance) {
    if (it.locked) return note('Unlock to salvage')
    if (it.fav) return note('A favourite is never salvaged')
    // Legendary, set, unique and ancestral items ask twice: salvage cannot be undone
    if (PRECIOUS.includes(it.rarity) && confirm !== it.uid) {
      setSel(it.uid)
      setConfirm(it.uid)
      return note(`Salvage again to destroy ${itemName(it)}`)
    }
    setConfirm('')
    const r = salvageItem(j, it.uid)
    if (r) {
      setSel('')
      setHover(null)
      done(`Salvaged · +${r.tidestones} tidestones${Object.keys(r.gems).length ? ', socketed gems returned' : ''}`)
    }
  }
  // A locked worn piece is a favourite: replacing one asks first
  const best = bestGear(j),
    favourites = best.filter((p) => j.equipped[p.slot]?.locked).length
  function equipBest() {
    if (favourites && confirm !== 'best') return setConfirm('best')
    setConfirm('')
    const on = best.filter((p) => equipItem(j, p.item, p.slot).ok)
    if (!on.length) return
    clampVitals(j)
    setSel('')
    setSlotSel(null)
    setFlash(on.map((p) => p.item.uid))
    done(`${on.length} better piece${on.length > 1 ? 's' : ''} equipped`)
  }

  const assign = (slot: number, id: string) => {
    s.satchel.assign(slot, id)
    done()
  }
  // Keys over a focused or hovered tile: E equips, F locks, X junks, Z salvages gear; an action bar key takes a charm or food
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || inspect || sheet || forge) return
      const key = e.key.toLowerCase(),
        id = hover?.key ?? (document.activeElement as HTMLElement | null)?.dataset.tile
      if (!id) return
      const it = gearOf(id)
      if (it) {
        if (e.repeat || key === j.settings.binds.inventory) return
        const worn = wornSlotOf(it.uid)
        if (key === 'e') primary(it, worn)
        else if (key === 'f') lock(it)
        else if (key === 'x' && !worn) junk(it)
        else if (key === 'z' && !worn) salvage(it)
        else return
        e.preventDefault()
        return
      }
      const slot = SLOT_KEYS.findIndex((k) => j.settings.binds[k] === key)
      if (slot >= 0 && barable(id) && (j.inventory[id] || 0) > 0) assign(slot, id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- hover and drag plumbing ----
  const hoverProps = (key: string) => ({
    onMouseEnter: (e: { currentTarget: HTMLElement }) => {
      see(key)
      if (!docked) setHover({ key, el: e.currentTarget }) // phones preview the piece picked: a finger leaves its hover behind
    },
    onMouseLeave: () => setHover(null),
    onFocus: (e: { currentTarget: HTMLElement }) => {
      see(key)
      if (!docked) setHover({ key, el: e.currentTarget }) // phones preview the piece picked: a finger leaves its hover behind
    },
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
  const gearTile = (it: ItemInstance, slot: Slot | null) => (
    <ItemTile
      key={it.uid}
      item={it}
      j={j}
      worn={!!slot}
      selected={sel === it.uid}
      fresh={!slot && !seen.has(it.uid)}
      className={slot && flash.includes(it.uid) ? 'chr-flash' : undefined}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey) return lock(it)
        setFull(docked && !junkMode && sel === it.uid) // phones: one tap previews, the next opens the card
        if (slot) return pickSlot(slot, it)
        if (junkMode && docked) pickGear(it, null)
        if (e.shiftKey || junkMode) return junk(it)
        pickGear(it, null)
      }}
      onDoubleClick={(e) => !docked && !junkMode && !e.shiftKey && !e.ctrlKey && !e.metaKey && primary(it, slot)}
      onContextMenu={(e) => {
        e.preventDefault()
        if (e.ctrlKey) return lock(it) // Ctrl-click on a Mac arrives as a context menu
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
            className={'chr-tile chr-slotempty' + (slotSel === slot ? ' on' : '')}
            aria-label={`${slotName(slot)}: empty`}
            onClick={() => pickSlot(slot)}
          >
            <span className="chr-ghost" aria-hidden>
              <ItemIcon item={ghostOf(slot)} size={72} />
            </span>
            <span className="chr-slotname">{SLOT_LABEL[slot]}</span>
          </button>
        )}
      </div>
    )
  }
  const spacer = (k: string) => <div key={k} className="chr-slot chr-gap" aria-hidden />

  const w = weapons[j.weapon],
    head = rate(j),
    tried = tryOn && BASE_BY_ID[tryOn.baseId] ? rate(withItem(j, tryOn, tryTo(tryOn))) : null,
    attrs = aggregateStats(j).attrs,
    points = attrPointsLeft(j),
    main = SCHOOL_ATTR[j.weapon],
    xpPct = Number.isFinite(xpTarget(j)) ? Math.min(100, Math.round((j.xp / Math.max(1, xpTarget(j))) * 100)) : 100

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
        onClick={() => {
          setFilter(id)
          if (slotSel === 'weapon') setSlotSel(null) // the school list gives way to the bag
        }}
      >
        {Icon ? <Icon /> : label}
      </button>
    )
  }

  // Phones: when the list is longer than the box, the last cell turns the page
  const list: (ItemInstance | string)[] = cat === 'gear' ? gearList : stackList,
    fits = room.cols * room.rows,
    per = !docked ? Infinity : list.length > fits ? Math.max(1, fits - 1) : fits,
    pages = Math.max(1, Math.ceil(list.length / per)),
    pageOf = cat + filter + sort,
    page = turned.of === pageOf ? Math.min(turned.page, pages - 1) : 0,
    shown = <T,>(all: T[]) => (docked ? all.slice(page * per, (page + 1) * per) : all)
  if (turned.of !== pageOf) setTurned({ of: pageOf, page: 0 }) // coming back to a list starts it over
  // The arrows of the phone's card: the next piece worn, or the next one of the list
  const step = (by: number) => {
    if (selSlot) {
      const on = [...LEFT, ...RIGHT].filter((sl): sl is Slot => !!sl && !!j.equipped[sl]),
        slot = on[(on.indexOf(selSlot) + by + on.length) % on.length]
      return pickSlot(slot, j.equipped[slot])
    }
    if (!list.length) return
    const at = list.findIndex((x) => (typeof x === 'string' ? x : x.uid) === sel),
      i = at < 0 ? 0 : (at + by + list.length) % list.length,
      next = list[i]
    setTurned({ of: pageOf, page: Math.floor(i / per) })
    if (typeof next === 'string') return setSel(next)
    see(next.uid)
    pickGear(next, null)
  }

  const gridCells = () => {
    const total = docked ? per : cat === 'gear' && filter === 'all' ? Math.max(STASH_MAX, Math.ceil(list.length / 30) * 30) : Math.max(30, Math.ceil(list.length / 30) * 30)
    const cells: ReactNode[] =
      cat === 'gear'
        ? shown(gearList).map((it) => gearTile(it, null))
        : shown(stackList).map((id) => (
            <div key={id} className="chr-cell">
            <ItemTile
              stack={{ id, count: j.inventory[id] }}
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
              {!docked && barable(id) && <KeyPick j={j} id={id} assign={assign} />}
            </div>
          ))
    for (let i = cells.length; i < total; i++) cells.push(<div key={'e' + i} className="chr-tile chr-empty" aria-hidden />)
    if (docked && pages > 1)
      cells.push(
        <button
          key="turn"
          type="button"
          className="chr-tile chr-turn"
          aria-label={`Page ${page + 1} of ${pages}, next page`}
          onClick={() => setTurned({ of: pageOf, page: (page + 1) % pages })}
        >
          <ChevronRight aria-hidden />
          {page + 1} / {pages}
        </button>,
      )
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
              <em>{!has(j, sc.requires) ? sc.hint : locked ? `Needs level ${req}` : sc.school + '  ·  ' + Math.round(weaponPower(schoolWeapon(j, n), n)) + ' power'}</em>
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
  const Craft = docked ? 'details' : 'div'
  const detail = () => {
    if (selGear) {
      const it = selGear,
        c = RARITY_COLORS[it.rarity],
        base = BASE_BY_ID[it.baseId],
        why = selSlot ? '' : lockOf(it),
        ringTo = !selSlot && isRing(baseSlot(it)) && slotSel && isRing(slotSel) ? slotSel : null
      return (
        <>
          {!docked && (
            <div className="chr-d-line">
              <b style={{ color: c.hex }}>{itemName(it)}</b>
              <span className="chr-meta">
                {rarityLabel(it)} · iLvl {it.ilvl} · Req {base?.reqLevel ?? 1}
                {selSlot ? ' · worn' : ''}
              </span>
            </div>
          )}
          <div className="chr-d-actions">
            {docked && selSlot === 'weapon' ? (
              <button
                type="button"
                className="chr-btn"
                onClick={() => {
                  setSel('')
                  setSlotSel('weapon')
                }}
              >
                Schools
              </button>
            ) : selSlot ? (
              <button type="button" className="chr-btn" disabled={selSlot === 'weapon'} title={selSlot === 'weapon' ? 'Equip another weapon to swap' : undefined} onClick={() => unequip(selSlot)}>
                Unequip
              </button>
            ) : (
              <button type="button" className="chr-btn pri" disabled={!!why} title={why || undefined} onClick={() => equip(it)}>
                {why || (ringTo ? `Equip · ${slotName(ringTo)}` : 'Equip')}
              </button>
            )}
            <button type="button" className="chr-btn" aria-pressed={!!it.locked} title="A locked item cannot be salvaged or annulled" onClick={() => lock(it)}>
              <Lock />
              {it.locked ? 'Locked' : 'Lock'}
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
                onClick={() => salvage(it)}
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
          {docked && <ItemTooltipCard item={it} j={j} equipped={!!selSlot} slot={ringTo ?? undefined} />}
          {(ORBS.some((o) => (j.inventory[o.id] || 0) > 0) || (it.rarity === 'rare' && (j.inventory.sigil_shard || 0) > 0 && (j.inventory.tidestone || 0) > 0)) && (
            // Crafting (SPEC2 §7.1-7.2): orbs the player holds, and the never-worse sigil reroll per affix on a rare item
            <Craft className="chr-d-craft">
              {docked && <summary className="chr-btn">Orbs and sigils</summary>}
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
            </Craft>
          )}
        </>
      )
    }
    if (selStack) {
      const id = selStack,
        h = heal(id)
      return (
        <>
          {!docked && (
            <div className="chr-d-line">
              <b>{stackName(id)}</b>
              <span className="chr-meta">
                {stackKind(id)} · Held {j.inventory[id]}
              </span>
            </div>
          )}
          <div className="chr-d-actions">
            <span className="chr-desc">{describe(id)}</span>
            {barable(id) && <KeyPick j={j} id={id} assign={assign} big />}
            {h ? (
              <button type="button" className="chr-btn pri" disabled={h > 0 ? j.hp >= maxHp(j) : j.spirit >= maxSpirit(j)} onClick={() => eat(id)}>
                Consume
              </button>
            ) : null}
          </div>
        </>
      )
    }
    if (docked) return null
    return cat === 'gear' ? (
      <div className="chr-keys">
        {KEY_HINTS.map(([k, what]) => (
          <span key={k}>
            <kbd>{k}</kbd>
            {what}
          </span>
        ))}
      </div>
    ) : (
      <div className="chr-d-line chr-meta">Select an item. Double-click or Enter to use it.</div>
    )
  }

  const modal = inspect || sheet || (!!forge && !!gearOf(forge))
  useEffect(() => {
    if (modal) return
    opener.current?.focus()
    opener.current = null
  }, [modal])
  // Phones: the card covers what was tapped, so focus goes into it and back when it closes
  const cardBox = useRef<HTMLDivElement>(null),
    cardOpen = docked && !!((selGear && full) || selStack)
  useEffect(() => {
    if (!cardOpen) return
    const from = document.activeElement as HTMLElement | null
    cardBox.current?.focus({ preventScroll: true })
    return () => from?.focus({ preventScroll: true })
  }, [cardOpen])
  const selBase = selGear && BASE_BY_ID[selGear.baseId]
  const body = detail()
  const detailCard = body && (
    <div
      className={'chr-detail' + (selGear || selStack ? ' open' : '')}
      style={docked && selGear ? ({ '--rc': RARITY_COLORS[selGear.rarity].hex } as CSSProperties) : undefined}
      inert={docked && modal}
      ref={cardBox}
      {...(docked ? { role: 'group', tabIndex: -1, 'aria-label': selGear ? itemName(selGear) : stackName(selStack) } : {})}
    >
      {docked && (
        <>
          <div className="chr-d-nav">
            <span className="chr-d-art" inert>
              {selGear ? <ItemTile item={selGear} j={j} worn={!!selSlot} /> : selStack && <ItemTile stack={{ id: selStack, count: j.inventory[selStack] }} />}
            </span>
            <span className="chr-d-title" aria-live="polite">
              <b>{selGear ? itemName(selGear) : stackName(selStack)}</b>
              <span className="chr-meta">
                {selGear
                  ? `${rarityLabel(selGear)} ${selBase?.weight ? selBase.weight + ' ' : ''}${slotName(selSlot ?? baseSlot(selGear)).toLowerCase()}${selBase && !itemName(selGear).includes(selBase.name) ? ` · ${selBase.name}` : ''} · item level ${selGear.ilvl}${selSlot ? ' · worn' : ''}`
                  : `${stackKind(selStack)} · held ${j.inventory[selStack]}`}
              </span>
            </span>
            <button
              type="button"
              className="chr-close"
              aria-label="Close item"
              onClick={() => {
                if (selStack) setSel('')
                setFull(false)
                setConfirm('')
              }}
            >
              <X />
            </button>
          </div>
          <div className="chr-d-step">
            <button type="button" aria-label="Previous item" onClick={() => step(-1)}>
              <ChevronLeft />
            </button>
            <button type="button" aria-label="Next item" onClick={() => step(1)}>
              <ChevronRight />
            </button>
          </div>
        </>
      )}
      {body}
    </div>
  )
  // Phones: what the tapped piece changes, in the place of the tabs and tools, so the hero, the totals and the bag stay in view
  const peek = docked && !junkMode ? selGear : undefined,
    peekWhy = peek && !selSlot ? lockOf(peek) : '',
    changes = peek && !selSlot && selBase ? compareItemWithEquipped(j, peek, tryTo(peek)) : []
  const card = hover && !docked && !drag && !inspect && !forge && !sheet ? hover : null,
    cardGear = card ? gearOf(card.key) : undefined
  const cardSlot = cardGear && !wornSlotOf(cardGear.uid) && isRing(baseSlot(cardGear)) && slotSel && isRing(slotSel) ? slotSel : undefined

  return (
    <div
      className="chr"
      ref={root}
      onDragEnd={() => setDrag(null)}
    >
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
              {Number.isFinite(xpTarget(j)) ? `${j.xp} / ${xpTarget(j)} xp` : 'Highest level'}
            </em>
          </span>
        </div>
        <div className="chr-head">
          {HEAD.map(([key, label, Icon]) => {
            const v = Math.round(head[key]),
              d = tried ? Math.round(tried[key]) - v : 0
            return (
              <div key={key}>
                <strong>{v.toLocaleString('en-US')}</strong>
                <span>
                  <Icon aria-hidden />
                  {label}
                </span>
                {d !== 0 && <em className={d > 0 ? 'up' : 'down'}><i>{d > 0 ? '▲ ' : '▼ '}</i>{(d > 0 ? '+' : '') + d.toLocaleString('en-US')}</em>}
              </div>
            )
          })}
        </div>
        <div className="chr-doll">
          <div className="chr-col">{LEFT.map(slotCell)}</div>
          <div className="chr-hero">
            <HeroDoll equipped={preview} weapon={previewWeapon} className="chr-herocanvas" />
            {tryOn && <span className="chr-try">Preview</span>}
          </div>
          <div className="chr-col">{RIGHT.map((sl, i) => (sl ? slotCell(sl) : spacer('g' + i)))}</div>
        </div>
        <div className="chr-attrs">
          {ATTR_KEYS.map((k) => (
            <span key={k} className={'chr-attr' + (main === k ? ' main' : '')} title={STAT_HELP[k]}>
              {ATTR_LABEL[k]}
              <b>{Math.round(attrs[k])}</b>
              {points > 0 && (
                <button
                  type="button"
                  className="chr-plus"
                  aria-label={`Add a point to ${ATTR_LABEL[k]}`}
                  onClick={() => {
                    const r = allocateAttr(j, k)
                    if (!r.ok) return note(r.reason ?? 'Cannot allocate')
                    done()
                  }}
                >
                  <Plus />
                </button>
              )}
            </span>
          ))}
          {points > 0 && (
            <span className="chr-points" aria-label={`${points} point${points > 1 ? 's' : ''} to spend`}>
              {docked ? points : `${points} point${points > 1 ? 's' : ''}`}
            </span>
          )}
          <button type="button" className="chr-btn chr-sheet" onClick={(e) => openFrom(e, () => setSheet(true))}>
            <Sparkles />
            {docked ? 'Stats' : 'Stats & Materials'}
          </button>
        </div>
      </div>

      <div className="chr-right" inert={modal}>
        <div className="chr-top">
          <div className="chr-cats" inert={!!peek} role="group" aria-label="Item categories">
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
            <div className="chr-tools" inert={!!peek}>
              <div className="chr-chips" role="group" aria-label="Filter by slot">
                {chip('all')}
                {CHIPS.map(chip)}
              </div>
              <button type="button" className="chr-btn" onClick={() => setSort(SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length])}>
                <ArrowDownWideNarrow />
                {SORT_LABEL[sort]}
              </button>
              <button
                type="button"
                className="chr-btn pri chr-best"
                disabled={!best.length}
                title="Wears the strongest piece you have for every slot"
                onBlur={() => setConfirm((c) => (c === 'best' ? '' : c))}
                onClick={equipBest}
              >
                <ArrowUpFromLine />
                {confirm === 'best' ? `Replace ${favourites} locked? Confirm` : `Best gear${best.length ? ` (${best.length})` : ''}`}
              </button>
            </div>
          )}
          {peek && (
            <div className="chr-peek" role="group" aria-label="Preview">
              <span className="chr-peek-text" aria-live="polite">
                <b style={{ color: RARITY_COLORS[peek.rarity].hex }}>{itemName(peek)}</b>
                <span className="chr-peek-list">
                  {peekWhy && <span className="down">{peekWhy}</span>}
                  {changes.map((d) => (
                    <span key={d.stat} className={d.delta > 0 ? 'up' : 'down'}>
                      {statText(d.stat, d.delta)}
                    </span>
                  ))}
                  {!changes.length && <span>{selSlot ? `Worn · ${itemPower(peek)} item power` : 'No stat change'}</span>}
                </span>
              </span>
              <button type="button" className="chr-btn" onClick={() => setFull(true)}>
                {changes.length > 3 ? `All ${changes.length} changes` : 'Details'}
              </button>
              <button type="button" className="chr-btn pri" disabled={!!peekWhy || selSlot === 'weapon'} onClick={() => primary(peek, selSlot)}>
                {selSlot ? 'Unequip' : 'Equip'}
              </button>
              <button type="button" className="chr-close" aria-label="Close preview" onClick={() => setSel('')}>
                <X />
              </button>
            </div>
          )}
        </div>
        <div
          className={'chr-gridbox' + (junkMode && cat === 'gear' ? ' junkmode' : '') + (drag?.from ? ' dropping' : '')}
          ref={box}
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
          {slotSel === 'weapon' ? schools : (
            <div className="chr-grid" style={docked ? { gridTemplate: `repeat(${room.rows}, minmax(0, 1fr)) / repeat(${room.cols}, minmax(0, 1fr))` } : undefined}>
              {gridCells()}
            </div>
          )}
        </div>
        {!docked && detailCard}
        <div className="chr-foot">
          {cat === 'gear' && (
            <div className="chr-bulk">
              <button
                type="button"
                className={'chr-btn' + (junkMode ? ' pri' : '')}
                title={junkMode ? 'Leave junk mode. The marks stay' : 'A click marks or unmarks junk'}
                onClick={() => {
                  setJunkMode(!junkMode)
                  if (docked) setSel('')
                }}
              >
                <Trash2 />
                {junkMode ? 'Done' : 'Junk mode'}
              </button>
              <button
                type="button"
                className="chr-btn"
                disabled={!lesser.length}
                aria-label={`Junk below rare (${lesser.length})`}
                title="Marks plain and magic pieces that are not an upgrade. Locked ones stay"
                onClick={() => {
                  lesser.forEach((it) => toggleJunk(j, it.uid))
                  done(`Marked ${lesser.length} as junk`)
                }}
              >
                {docked ? `Lesser · ${lesser.length}` : `Junk below rare (${lesser.length})`}
              </button>
              {junkMode && junkCount ? (
                <button
                  type="button"
                  className="chr-btn"
                  onClick={() => {
                    j.stash.filter((it) => it.junk).forEach((it) => toggleJunk(j, it.uid))
                    done('Junk marks removed')
                  }}
                >
                  Unmark all
                </button>
              ) : (
                <button
                  type="button"
                  className="chr-btn"
                  title="Which gear drops you pick up"
                  onClick={() => {
                    j.lootFilter = LOOT[(LOOT.indexOf(loot) + 1) % LOOT.length]
                    done()
                  }}
                >
                  {LOOT_LABEL[loot]}
                </button>
              )}
              <button
                type="button"
                className="chr-btn"
                aria-label={confirm === 'junk' ? `Salvage ${junkCount}? Confirm` : `Salvage junk (${junkCount})`}
                disabled={!junkCount}
                onBlur={() => setConfirm((c) => (c === 'junk' ? '' : c))}
                onClick={() => {
                  if (confirm !== 'junk') return setConfirm('junk')
                  setConfirm('')
                  const r = salvageJunk(j)
                  done(`Salvaged ${r.count} · +${r.tidestones} tidestones`)
                }}
              >
                {confirm === 'junk' ? (docked ? `Sure? · ${junkCount}` : `Salvage ${junkCount}? Confirm`) : docked ? `Salvage · ${junkCount}` : `Salvage junk (${junkCount})`}
              </button>
            </div>
          )}
          <div className="chr-money">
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
          </div>
        </div>
      </div>
      {cardOpen && detailCard}

      {card && cardGear && !docked && (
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
export function GearVault({ j, done, note }: Pick<Props, 'j' | 'done' | 'note'>) {
  const [sel, setSel] = useState('')
  const fj = j as ForgeJourney,
    vault = fj.gearVault ?? [],
    order = (list: ItemInstance[]) =>
      [...list].sort((a, b) => RARITIES_ORDER.indexOf(b.rarity) - RARITIES_ORDER.indexOf(a.rarity) || itemPower(b) - itemPower(a))
  const inVault = vault.find((it) => it.uid === sel),
    it = inVault ?? j.stash.find((x) => x.uid === sel)
  function move(item: ItemInstance, toVault: boolean) {
    const r = toVault ? moveToVault(fj, item.uid) : moveFromVault(fj, item.uid)
    if (!r.ok) return note(r.reason ?? 'Cannot move')
    setSel('')
    done(`${itemName(item)} ${toVault ? 'stored' : 'taken back'}`)
  }
  const bag = (title: string, list: ItemInstance[], cap: number, toVault: boolean) => (
    <section>
      <h3>
        <span>{title}</span>
        <span>
          {list.length} / {cap}
        </span>
      </h3>
      <div className="chr-gridbox">
        <div className="chr-grid">
          {order(list).map((x) => (
            <ItemTile
              key={x.uid}
              item={x}
              j={j}
              selected={sel === x.uid}
              onClick={() => setSel(x.uid)}
              onDoubleClick={() => move(x, toVault)}
              onContextMenu={(e) => {
                e.preventDefault()
                move(x, toVault)
              }}
            />
          ))}
          {Array.from({ length: Math.max(0, Math.min(cap, 48) - list.length) }, (_, i) => (
            <div key={'e' + i} className="chr-tile chr-empty" aria-hidden />
          ))}
        </div>
      </div>
    </section>
  )
  return (
    <div className="vlt">
      {bag('Gear vault', vault, GEAR_VAULT_MAX, false)}
      {bag('Stash', j.stash, STASH_MAX, true)}
      <aside className="vlt-side">
        {it ? (
          <>
            <ItemTooltipCard item={it} j={j} equipped />
            <button type="button" className="chr-btn pri" onClick={() => move(it, !inVault)}>
              {inVault ? 'Take to stash' : 'Store in vault'}
            </button>
          </>
        ) : (
          <p className="chr-meta">Select a piece, then store it or take it back. Double-click moves it at once.</p>
        )}
      </aside>
    </div>
  )
}
