import type { Combat } from '@/game/combat'
import type { Zone } from '@/game/zones'

// Zone star spokes as [zone, dx, dy]; thrust is the centre dot
const zoneSpokes: [Zone, number, number][] = [
  ['top', 0, -1],
  ['left', -1, 0],
  ['right', 1, 0],
  ['low', 0, 1],
  ['thrust', 0, 0],
]

// Shared by the campaign HUD and the playtest lab: aim (sun), incoming mob zone (sea), guarded bracket
export function ZoneStar({ c }: { c: Combat }) {
  return (
    <svg className="zone-star" viewBox="-50 -50 100 100" aria-hidden="true">
      {zoneSpokes.map(([z, x, y]) => {
        const incoming = c.mobs.some((m) => m.hp > 0 && m.wind > 0 && m.zone === z)
        const guarded = c.guard && z === c.guardZone
        const cls = `${z === c.aim ? ' aim' : ''}${incoming ? ' incoming' : ''}${guarded ? ' guarded' : ''}`
        // The guard bracket: a cap across the spoke tip, or a ring round the thrust dot
        return z === 'thrust' ? (
          <g key={z}>
            <circle className={'spoke' + cls} r={5} />
            {guarded && <circle className="guard-cap" r={10} />}
          </g>
        ) : (
          <g key={z}>
            <line className={'spoke' + cls} x1={x * 12} y1={y * 12} x2={x * 40} y2={y * 40} />
            {guarded && <line className="guard-cap" x1={x * 40 - y * 7} y1={y * 40 + x * 7} x2={x * 40 + y * 7} y2={y * 40 - x * 7} />}
          </g>
        )
      })}
    </svg>
  )
}
