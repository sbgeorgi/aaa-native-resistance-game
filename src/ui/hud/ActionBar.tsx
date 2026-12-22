import type { CSSProperties } from 'react'
import { Cherry, CloudFog, CloudLightning, Croissant, Cross, Droplets, Fish, Flame, FlaskConical, Gem, Leaf, Megaphone, Package, PawPrint, ShieldHalf, Sprout, type LucideIcon } from 'lucide-react'
import { items, type Action } from '@/game/catalog'
import { maxHp } from '@/game/journey'
import type { CharmId, SlotView, SUPPLIES } from '@/game/satchel'
import type { Simulation } from '@/game/simulation'

const ICON: Record<CharmId | (typeof SUPPLIES)[number], LucideIcon> = {
  fire_gourd: Flame, thunder_conch: Megaphone, storm_glass: CloudLightning, glass_ward: ShieldHalf,
  smoke_bundle: CloudFog, snare_vine: Sprout, caiman_whistle: PawPrint, breath_pearl: Droplets,
  salve: Cross, tonic: FlaskConical, bread: Croissant, guava: Cherry, reef_fish: Fish, leaf: Leaf, pearl: Gem,
}

export function ActionBar({ sim, view }: { sim: Simulation; view: SlotView[] }) {
  return (
    <div className="satchel-bar" role="group" aria-label="Action bar">
      {view.map((v, k) => {
        const action = `slot${k + 1}` as Action,
          Icon = v.id ? (ICON[v.id as CharmId] ?? Package) : null,
          wait = v.left > 0 ? Math.ceil(v.left) : 0,
          label = v.id ? `${v.name} ×${v.n}${wait ? `, ready in ${wait} s` : ''} (${sim.key(action)})` : `Key ${sim.key(action)}, empty`
        // Pressed on pointer down: a second finger (the first on the stick) never produces a click
        const fire = () => {
          sim.input.down(action)
          sim.input.up(action)
        }
        return (
          <button
            key={k}
            type="button"
            title={label}
            aria-label={label}
            className={'slot' + (!v.n || !v.usable ? ' spent' : '') + (items[v.id]?.heal && sim.j.hp < maxHp(sim.j) * 0.5 && v.n ? ' low' : '')}
            onPointerDown={(e) => e.button === 0 && fire()} // touch and pen report 0 too
            onClick={(e) => !e.detail && fire()} // keyboard and screen readers
            onContextMenu={(e) => e.preventDefault()}
          >
            {Icon && <Icon />}
            {wait > 0 && <i className="sweep" style={{ '--cd': v.of ? v.left / v.of : 1 } as CSSProperties}>{wait}</i>}
            {v.id && <b>{v.n}</b>}
            <em>{sim.key(action)}</em>
          </button>
        )
      })}
    </div>
  )
}
