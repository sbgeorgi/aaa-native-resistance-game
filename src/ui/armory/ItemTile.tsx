'use client'
// One square item tile, used by the bag grid and the paper doll slots (0.19). Gear shows its rarity frame and corner marks;
// a stack shows its art and count. The tile is a <button>: the host decides what click, double-click and drag do.
import type { ButtonHTMLAttributes, CSSProperties } from 'react'
import { Crown, Feather, Fish, Gem, Heart, Leaf, Lock, PackageOpen, Shell, Sparkle, Sparkles, Star, Trash2, Trees, Wheat, ArrowUp } from 'lucide-react'
import { items } from '@/game/catalog'
import {
  BASE_BY_ID, GEM_BY_ID, MATERIALS, MATERIAL_IDS, RARITY_COLORS, isMythic, isSovereign, itemPower, rarityLabel, targetSlot, type ItemInstance, type JourneyLike,
} from '@/game/items'
import { ItemIcon, StackIcon, hasStackArt } from './ItemIcon'
import { itemName } from './ItemTooltipCard'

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
// What a salvage paid: the tidestones and any bonus material (salvageItem's return).
export const salvageText = (r: { tidestones: number; bonus: Record<string, number> }): string =>
  `Salvaged · +${r.tidestones} tidestones` + Object.entries(r.bonus).map(([id, n]) => `, +${n} ${MATERIALS.find((m) => m.id === id)?.name ?? stackName(id)}`).join('')

const GEM_COLOR: Record<string, string> = {
  jade: '#58c48f', pearl: '#ebe6d6', amber: '#e3a53f', obsidian: '#8a8fa8', coral: '#e57a62', larimar: '#62c9dc', guanin: '#d8b64e',
}
// Colour of one socket dot: the gem's kind; a rite and an invocation each get one hue; unknown ids read as gold.
export const socketColor = (id: string): string =>
  GEM_COLOR[GEM_BY_ID[id]?.kind ?? ''] ?? (id.startsWith('glyph_r') ? '#8fd6c9' : id.startsWith('glyph_i') ? '#c9a4ea' : '#eac079')

type Journeyish = Pick<JourneyLike, 'equipped' | 'level'>
export type ItemTileProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  item?: ItemInstance                     // a gear piece (needs j)
  j?: Journeyish
  worn?: boolean                          // the piece is on the doll: no upgrade arrow
  stack?: { id: string; count: number }   // or a stackable
  selected?: boolean
  size?: number                           // art size in px; CSS scales it to the tile
}

export function ItemTile({ item, j, worn, stack, selected, size = 72, className, ...btn }: ItemTileProps) {
  const cls = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(' ')
  if (item) {
    const base = BASE_BY_ID[item.baseId],
      c = RARITY_COLORS[item.rarity],
      tooLow = !!base && !!j && j.level < base.reqLevel,
      cur = !worn && j && base ? j.equipped[targetSlot(j.equipped, item)] : undefined,
      better = !worn && !tooLow && !!j && !!base && (!cur || itemPower(item) > itemPower(cur)),
      greater = item.affixes.filter((a) => a.tier >= 8).length,
      mw = item.mw?.rank ?? 0,
      mythic = isMythic(item),
      sovereign = isSovereign(item),
      sockets = item.sockets ?? []
    const label = [
      itemName(item),
      rarityLabel(item),
      sovereign && 'Sovereign',
      `item level ${item.ilvl}`,
      worn && 'worn',
      item.locked && 'locked',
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
        className={cls('chr-tile', 'chr-gear', 'b-frame', selected && 'on', tooLow && 'low', item.junk && 'junk', className)}
        style={{ '--rc': c.hex, '--rb': c.border, '--rbg': c.bg } as CSSProperties}
        data-tile={item.uid}
        data-rarity={item.rarity}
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
          {mythic && <Sparkle className="myth" />}
          {sovereign && <Crown className="sov" />}
          {better && <ArrowUp className="up" />}
          {item.locked && <Lock />}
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
  const id = stack?.id ?? ''
  return (
    <button
      type="button"
      {...btn}
      aria-label={`${stackName(id)}, ${stack?.count ?? 0}`}
      className={cls('chr-tile', 'chr-stack', 'b-frame', selected && 'on', className)}
      data-tile={id}
    >
      <span className="chr-art">{hasStackArt(id) ? <StackIcon id={id} size={size} /> : itemIcon(id)}</span>
      <span className="chr-m chr-count" aria-hidden>
        {stack?.count}
      </span>
    </button>
  )
}
