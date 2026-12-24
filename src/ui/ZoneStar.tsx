import type { Combat } from '@/game/combat'
import { MIRROR, type Zone } from '@/game/zones'
import { dist } from '@/game/world'

// Directional fields, ported from the combat lab reticle: four swing wedges and a thrust disc
type Swing = Exclude<Zone, 'thrust'>
const ANG: Record<Swing, [number, number]> = { top: [-40, 40], right: [50, 130], low: [140, 220], left: [230, 310] }
const SWINGS: Swing[] = ['top', 'right', 'low', 'left']
export const GLYPH: Record<Zone, string> = { top: '↑', left: '←', right: '→', low: '↓', thrust: '●' }
function sector(r0: number, r1: number, a0: number, a1: number) {
  const p = (r: number, a: number) => `${60 + r * Math.sin((a * Math.PI) / 180)},${60 - r * Math.cos((a * Math.PI) / 180)}`
  return `M${p(r1, a0)} A${r1},${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0},${r0} 0 0 0 ${p(r0, a0)} Z`
}

// Screen sides are the player's: an incoming swing shows where to guard, a foe guard shows where not to strike
export function ZoneStar({ c, showText = true }: { c: Combat; showText?: boolean }) {
  const j = c.sim.j
  // one foe for both arcs: the next blow, else the focused foe, else the nearest; a shot has no side, so no wedge
  const next = c.incoming, foe = next?.foe ?? c.focus ?? (c.nearest && dist(c.nearest, j) < 9 && !c.nearest.boat ? c.nearest : null),
    winding = next?.tell,
    incoming = winding?.zone ?? null,
    progress = winding ? Math.max(0.12, 1 - winding.left / Math.max(0.01, winding.total)) : 0,
    hot = winding?.kind === 'dodge' ? 'heavy' : winding && winding.left <= c.parryWindow() ? 'open' : 'red',
    blocked = foe?.guard && foe.wind <= 0 && foe.stun <= 0 ? MIRROR[foe.guard] : null
  const swing = (z: Swing) => {
    const [a0, a1] = ANG[z]
    return (
      <g key={z}>
        <path d={sector(20, 46, a0, a1)} className={c.litZone === z ? 'mine' : 'idle'} />
        {incoming === z && <path d={sector(20, 20 + 26 * progress, a0, a1)} className={'incoming ' + hot} />}
        {blocked === z && <path d={sector(47, 52, a0 + 4, a1 - 4)} className="foe-guard" />}
      </g>
    )
  }
  return (
    <svg className="zone-star" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <radialGradient id="zone-gold">
          <stop offset="0%" stopColor="#ffd98a" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#ffb347" stopOpacity="0.55" />
        </radialGradient>
      </defs>
      {SWINGS.map(swing)}
      <circle cx="60" cy="60" r="15" className={c.litZone === 'thrust' ? 'mine' : 'idle'} />
      {incoming === 'thrust' && <circle cx="60" cy="60" r={14 * progress} className={'incoming ' + hot} />}
      {blocked === 'thrust' && <circle cx="60" cy="60" r="17.5" className="foe-guard ring" />}
      {c.guard && <circle className="my-guard" cx="60" cy="60" r="55" />}
      {c.counter > 0 && <circle className="riposte" cx="60" cy="60" r="57" strokeDasharray={`${(c.counter / 2.4) * 358} 400`} transform="rotate(-90 60 60)" />}
      {c.charge > 0 && <circle className="charge" cx="60" cy="60" r="55" strokeDasharray={`${Math.min(1, c.charge / 1.25) * 346} 400`} transform="rotate(-90 60 60)" />}
      <text x="60" y="7" textAnchor="middle">
        {showText && winding?.kind === 'dodge' ? 'HEAVY · DODGE' : showText && incoming ? 'INCOMING ' + GLYPH[incoming] : c.counter > 0 ? 'RIPOSTE' : ''}
      </text>
    </svg>
  )
}
