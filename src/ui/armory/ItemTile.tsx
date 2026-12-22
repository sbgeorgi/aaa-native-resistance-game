'use client'
// One square item tile, used by the bag grid and the paper doll slots (0.19). Gear shows its rarity frame and corner marks;
// a stack shows its art and count. The tile is a <button>: the host decides what click, double-click and drag do.
import type { ButtonHTMLAttributes, CSSProperties } from 'react'
import { Feather, Fish, Gem, Heart, Leaf, Lock, PackageOpen, Shell, Sparkles, Star, Trash2, Trees, Wheat, ArrowUp } from 'lucide-react'
import { items } from '@/game/catalog'
import {
  BASE_BY_ID, GEM_BY_ID, MATERIAL_IDS, RARITY_COLORS, rarityLabel, type ItemInstance, type JourneyLike,
} from '@/game/items'
import { ItemIcon, StackIcon, hasStackArt } from './ItemIcon'
import { itemName } from './ItemTooltipCard'
import { isUpgrade } from './bag'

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

const RARITY_PIPS: Record<ItemInstance['rarity'], number> = { normal: 0, magic: 1, rare: 2, legendary: 3, unique: 4, set: 3, ancestral: 5 }

type Journeyish =Pick<JourneyLike, 'equipped' | 'level'>
export type ItemTileProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  item?: ItemInstance                     // a gear piece (needs j)
  j?: Journeyish
  worn?: boolean                          // the piece is on the doll: no upgrade arrow
  stack?: { id: string; count: number }   // or a stackable
  selected?: boolean
  fresh?: boolean                         // not yet looked at
  size?: number                           // art size in px; CSS scales it to the tile
}

export function ItemTile({ item, j, worn, stack, selected, fresh, size = 72, className, ...btn }: ItemTileProps) {
  const cls = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ')
  if (item) {
    const base = BASE_BY_ID[item.baseId],
      c = RARITY_COLORS[item.rarity],
      tooLow = !!base && !!j && j.level < base.reqLevel,
      better = !worn && !!j && isUpgrade(item, j),
      greater = item.affixes.filter((a) => a.tier >= 8).length,
      mw = item.mw?.rank ?? 0,
      sockets = item.sockets ?? []
    const label = [
      itemName(item),
      rarityLabel(item),
      `item level ${item.ilvl}`,
      worn && 'worn',
      item.locked && 'locked',
      item.junk && 'marked as junk',
      better && 'better than worn',
      tooLow && `needs level ${base.reqLevel}`,
      fresh && 'new',
    ]
      .filter(Boolean)
      .join(', ')
    return (
      <button
        type="button"
        {...btn}
        aria-label={label}
        className={cls('chr-tile', 'chr-gear', selected && 'on', tooLow && 'low', item.junk && 'junk', className)}
        style={{ '--rc': c.hex, '--rb': c.border, '--rbg': c.bg } as CSSProperties}
        data-tile={item.uid}
      >
        <span className="chr-art">
          <ItemIcon item={item} size={size} />
        </span>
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
          {item.junk && <Trash2 className="bin" />}
        </span>
        {tooLow && <Lock className="chr-lvl" aria-hidden />}
        {fresh && <i className="chr-new" aria-hidden />}
        {/* rarity by shape as well as colour: pips count the tier, hollow ones are a set */}
        {RARITY_PIPS[item.rarity] > 0 && (
          <span className={cls('chr-rar', item.rarity === 'set' && 'hollow')} aria-hidden>
            {Array.from({ length: RARITY_PIPS[item.rarity] }, (_, i) => (
              <i key={i} />
            ))}
          </span>
        )}
        {sockets.length > 0 && (
          <span className="chr-m chr-sockets" aria-hidden>
            {sockets.map((s, i) =>
              s && hasStackArt(s) ? (
                <StackIcon key={i} id={s} size={16} />
              ) : (
                <i key={i} className={s ? 'full' : ''} style={s ? { background: socketColor(s) } : undefined} />
              ),
            )}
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
  const id = stack?.id ?? ''
  return (
    <button
      type="button"
      {...btn}
      aria-label={`${stackName(id)}, ${stack?.count ?? 0}`}
      className={cls('chr-tile', 'chr-stack', selected && 'on', className)}
      data-tile={id}
    >
      <span className="chr-art">{hasStackArt(id) ? <StackIcon id={id} size={size} /> : itemIcon(id)}</span>
      <span className="chr-m chr-count" aria-hidden>
        {stack?.count}
      </span>
    </button>
  )
}
