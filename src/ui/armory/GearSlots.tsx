import {
  CircleDot,
  Columns2,
  Crosshair,
  Crown,
  Feather,
  Footprints,
  Gem,
  Hammer,
  Hand,
  HardHat,
  Shell,
  Shield,
  ShieldHalf,
  Shirt,
  Slash,
  Sun,
  Sword,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react'
import { BASE_BY_ID, RARITY_COLORS, type ItemInstance, type Slot } from '@/game/items'
import { itemName } from './ItemTooltipCard'

// Base icons are lucide names in data.ts (BaseDef.icon); this maps the ones the bases use.
const ICONS: Record<string, LucideIcon> = {
  CircleDot, Columns2, Crosshair, Crown, Feather, Footprints, Gem, Hammer, Hand, HardHat, Shell, Shield, ShieldHalf, Shirt, Slash, Sun, Sword,
  WandSparkles,
}
export const SLOT_LABEL: Record<Slot, string> = {
  weapon: 'Weapon',
  offhand: 'Offhand',
  helm: 'Helm',
  chest: 'Chest',
  gloves: 'Gloves',
  legs: 'Legs',
  boots: 'Boots',
  amulet: 'Amulet',
  ring1: 'Ring',
  ring2: 'Ring',
}
export const SLOT_ICON: Record<Slot, LucideIcon> = {
  weapon: Sword,
  offhand: Shield,
  helm: HardHat,
  chest: Shirt,
  gloves: Hand,
  legs: Columns2,
  boots: Footprints,
  amulet: Gem,
  ring1: CircleDot,
  ring2: CircleDot,
}
const itemIconOf = (it: ItemInstance) => ICONS[BASE_BY_ID[it.baseId]?.icon] ?? Gem

// Paper doll (concept from attempt C ui/Gear.tsx): 9 slots in a 3x3 grid, read top to bottom like the figure.
const DOLL: Slot[] = ['amulet', 'helm', 'ring1', 'weapon', 'chest', 'offhand', 'gloves', 'boots', 'ring2']

export function GearSlots({
  equipped,
  selected,
  onSelect,
}: {
  equipped: Partial<Record<Slot, ItemInstance>>
  selected: Slot
  onSelect: (slot: Slot) => void
}) {
  return (
    <div
      role="group"
      aria-label="Equipped gear"
      style={{
        display: 'grid',
        gridTemplate: 'repeat(3, minmax(0, 1fr)) / repeat(3, minmax(0, 1fr))',
        gap: '0.7em',
        height: '100%',
        minHeight: 0,
      }}
    >
      {DOLL.map((slot) => {
        const it = equipped[slot],
          c = it && RARITY_COLORS[it.rarity],
          Icon = it ? itemIconOf(it) : SLOT_ICON[slot],
          on = slot === selected
        return (
          <button
            key={slot}
            aria-pressed={on}
            aria-label={`${SLOT_LABEL[slot]}${slot.startsWith('ring') ? ' ' + slot.slice(4) : ''}: ${it ? itemName(it) : 'empty'}`}
            onClick={() => onSelect(slot)}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.35em',
              minHeight: 0,
              overflow: 'hidden',
              padding: '0.5em',
              textAlign: 'center',
              border: `1px solid ${on ? 'var(--gold)' : (c?.border ?? 'var(--line)')}`,
              background: c?.bg ?? 'rgba(10, 18, 16, 0.45)',
              boxShadow: on ? 'inset 0 0 0 1px var(--gold)' : undefined,
              opacity: it ? 1 : 0.62,
            }}
          >
            <Icon style={{ width: '32%', height: '32%', maxWidth: 46, maxHeight: 46, color: c?.hex ?? 'var(--muted)' }} />
            <small style={{ color: 'var(--muted)', fontSize: 'max(12px, 0.78em)', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
              {SLOT_LABEL[slot]}
            </small>
            <strong style={{ color: c?.hex ?? 'var(--muted)', fontSize: 'max(12px, 0.9em)', lineHeight: 1.25 }}>
              {it ? itemName(it) : 'Empty'}
            </strong>
          </button>
        )
      })}
    </div>
  )
}
