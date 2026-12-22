'use client'
// One square item tile, used by the bag grid and the paper doll slots (0.19). Gear shows its rarity frame and corner marks;
// a stack shows its art and count. The tile is a <button>: the host decides what click, double-click and drag do.
import type { ButtonHTMLAttributes, CSSProperties } from 'react'
import { Feather, Fish, Gem, Heart, Leaf, Lock, PackageOpen, Shell, Sparkles, Star, Trash2, Trees, Wheat, ArrowUp } from 'lucide-react'
import { items } from '@/game/catalog'
import {
  BASE_BY_ID, GEM_BY_ID, MATERIAL_IDS, RARITY_COLORS, itemPower, rarityLabel, targetSlot, type ItemInstance, type JourneyLike,
} from '@/game/items'
import { ItemIcon, StackIcon, hasStackArt } from './ItemIcon'
import { itemName } from './ItemTooltipCard'
import { gearArt, stackArt } from './art'
import { footprint } from './vault-grid'

// The supply glyphs of the 0.18 backpack (kept for the Craft tab and for stacks without 0.19 art).
export const itemIcon = (id: string) => {
  const item = items[id]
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

// What a stack is, even when the catalog has no entry for it yet (materials and gems carry their own tables).
export const stackKind = (id: string): string =>
  items[id]?.kind ?? (id.startsWith('gem_') ? 'Gem' : id.startsWith('glyph_') ? 'Glyph' : id.startsWith('manual_') ? 'Manual' : (MATERIAL_IDS as readonly string[]).includes(id) ? 'Material' : 'Supply')
export const stackName = (id: string): string => items[id]?.name ?? id

const GEM_COLOR: Record<string, string> = {
  jade: '#58c48f', pearl: '#ebe6d6', amber: '#e3a53f', obsidian: '#8a8fa8', coral: '#e57a62', larimar: '#62c9dc', guanin: '#d8b64e',
}
// Colour of one socket dot: the gem's kind; a rite and an invocation each get one hue; unknown ids read as gold.
export const socketColor = (id: string): string =>
  GEM_COLOR[GEM_BY_ID[id]?.kind ?? ''] ?? (id.startsWith('glyph_r') ? '#8fd6c9' : id.startsWith('glyph_i') ? '#c9a4ea' : '#eac079')

type Journeyish = Pick<JourneyLike, 'equipped' | 'level'>
// Painted art first (Armory 2, art.ts), then the 3D snapshot / glyph the tile always had.
const Painted = ({ src }: { src: string }) => (
  // eslint-disable-next-line @next/next/no-img-element -- a static matted webp from /public, nothing for next/image to optimise
  <img className="chr-paint" src={src} alt="" draggable={false} decoding="async" />
)

export type ItemTileProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  item?: ItemInstance                     // a gear piece (needs j)
  j?: Journeyish
  worn?: boolean                          // the piece is on the doll: no upgrade arrow
  stack?: { id: string; count: number }   // or a stackable
  selected?: boolean
  size?: number                           // art size in px; CSS scales it to the tile
  grid?: boolean                          // backpack grid: the well takes its footprint (weapons tall, chest 2x3...)
  hit?: boolean                           // search highlight
  dim?: boolean                           // a search is on and this one does not match
}

export function ItemTile({ item, j, worn, stack, selected, size = 72, grid, hit, dim, className, style, ...btn }: ItemTileProps) {
  const cls = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ')
  if (item) {
    const base = BASE_BY_ID[item.baseId],
      c = RARITY_COLORS[item.rarity],
      tooLow = !!base && !!j && j.level < base.reqLevel,
      cur = !worn && j && base ? j.equipped[targetSlot(j.equipped, item)] : undefined,
      better = !worn && !tooLow && !!j && !!base && (!cur || itemPower(item) > itemPower(cur)),
      greater = item.affixes.filter((a) => a.tier >= 8).length,
      mw = item.mw?.rank ?? 0,
      sockets = item.sockets ?? [],
      art = gearArt(item),
      fp = grid && base ? footprint(base.slot, base.family) : undefined
    const label = [
      itemName(item),
      rarityLabel(item),
      `item level ${item.ilvl}`,
      worn && 'worn',
      item.locked && 'locked',
      item.fav && 'favorite',
      item.junk && 'marked as junk',
      better && 'better than worn',
      tooLow && `needs level ${base.reqLevel}`,
    ]
      .filter(Boolean)
      .join(', ')
    return (
      <button
        type="button"
        {...btn}
        aria-label={label}
        className={cls('chr-tile', 'chr-gear', 'a-well', selected && 'on', tooLow && 'low', item.junk && 'junk', hit && 'hit', dim && 'dim', fp && fp.w * fp.h > 1 && 'big', className)}
        style={{
          '--rc': c.hex,
          '--rb': c.border,
          '--rbg': c.bg,
          ...(fp ? { gridColumn: `span ${fp.w}`, gridRow: `span ${fp.h}` } : null),
          ...style,
        } as CSSProperties}
        data-rarity={item.rarity}
        data-tile={item.uid}
      >
        <span className="chr-art">{art ? <Painted src={art.src} /> : <ItemIcon item={item} size={size} />}</span>
        {greater > 0 && (
          <span className="chr-m chr-stars" aria-hidden>
            {Array.from({ length: Math.min(greater, 3) }, (_, i) => (
              <Star key={i} fill="currentColor" />
            ))}
          </span>
        )}
        <span className="chr-m chr-flags" aria-hidden>
          {better && <ArrowUp className="up" />}
          {item.locked && <Lock />}
          {item.fav && <Heart />}
          {item.junk && <Trash2 className="bin" />}
        </span>
        {tooLow && <Lock className="chr-lvl" aria-hidden />}
        {sockets.length > 0 && (
          <span className="chr-m chr-sockets" aria-hidden>
            {sockets.map((s, i) => (
              <i key={i} className={s ? 'full' : ''} style={s ? { background: socketColor(s) } : undefined} />
            ))}
          </span>
        )}
        {mw > 0 && (
          <span className="chr-m chr-mw" aria-hidden>
            +{mw}
          </span>
        )}
      </button>
    )
  }
  const id = stack?.id ?? '',
    sArt = stackArt(id)
  return (
    <button
      type="button"
      {...btn}
      aria-label={`${stackName(id)}, ${stack?.count ?? 0}`}
      className={cls('chr-tile', 'chr-stack', 'a-well', selected && 'on', hit && 'hit', dim && 'dim', className)}
      style={style}
      data-tile={id}
    >
      <span className="chr-art">{sArt ? <Painted src={sArt.src} /> : hasStackArt(id) ? <StackIcon id={id} size={size} /> : itemIcon(id)}</span>
      <span className="chr-m chr-count" aria-hidden>
        {stack?.count}
      </span>
    </button>
  )
}
