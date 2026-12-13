import { useState } from 'react'
import { Anchor, ArrowRight, Check, Compass, Flag, MapPin, Navigation, Sun, Waypoints } from 'lucide-react'
import { isFree, radius, towns, pinPosition, type Journey, type Pin } from '../game/world'
import { scenes } from '../content'
import { Emblem } from './Chrome'

const mapX = (x: number) => (x + 455) * 0.88 + 18
const mapY = (z: number) => (z + 292) * 0.88 + 22
function outline(index: number, scale: number) {
  const town = towns[index]
  return (
    Array.from({ length: 96 }, (_, i) => {
      const a = (i / 96) * Math.PI * 2
      const r = radius(index, a) * scale
      return `${i === 0 ? 'M' : 'L'}${mapX(town.x + Math.cos(a + town.angle) * r).toFixed(1)} ${mapY(town.z + Math.sin(a + town.angle) * r).toFixed(1)}`
    }).join(' ') + ' Z'
  )
}
const contours = towns.map((_, i) => [1.28, 1.16, 1.06, 1, 0.84, 0.69, 0.52, 0.33].map((r) => outline(i, r)))

export function Atlas({
  journey,
  onPin,
  onTravel,
}: {
  journey: Journey
  onPin: (p: Pin | null) => void
  onTravel: (i: number) => void
}) {
  const [selected, setSelected] = useState(journey.pin?.site ?? journey.home)
  const [kind, setKind] = useState<Pin['kind']>(journey.pin?.kind ?? 'town')
  const [scale, setScale] = useState(1)
  const town = towns[selected]
  const pinned = journey.pin?.site === selected && journey.pin?.kind === kind
  const reachable = journey.visited.includes(selected) || isFree(journey, selected)
  const waypoint = journey.pin ? pinPosition(journey.pin) : null
  return (
    <main className="book-page atlas-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="small-diamond" />
            Navigator's atlas
          </div>
          <h1>World map</h1>
        </div>
        <div className="page-meta">
          <Compass size={16} />
          {journey.visited.length} of 6 islands discovered
        </div>
      </div>
      <div className="atlas-layout">
        <div className="map-canvas">
          <div className="chart-caption">
            Chart no. 01<span>The free archipelago</span>
          </div>
          <svg
            viewBox="0 0 740 540"
            role="img"
            aria-label="Interactive chart of six islands. Select an island to chart a course."
            className="island-chart"
          >
            <defs>
              <pattern id="grid" width="42" height="42" patternUnits="userSpaceOnUse">
                <path d="M42 0H0V42" fill="none" stroke="#73877c" strokeWidth=".6" opacity=".25" />
              </pattern>
              <pattern id="waves" width="29" height="23" patternUnits="userSpaceOnUse">
                <path d="m4 18q4-3 8 0t8 0" fill="none" stroke="#678275" strokeWidth=".65" opacity=".23" />
              </pattern>
              <pattern id="mountains" width="20" height="17" patternUnits="userSpaceOnUse">
                <path
                  d="m1 15 6-9 6 9m-5-7 1 6m4 0 3-5 4 5"
                  fill="none"
                  stroke="#c3bd8d"
                  strokeWidth=".65"
                  opacity=".4"
                />
              </pattern>
            </defs>
            <rect width="740" height="540" fill="url(#grid)" />
            <rect width="740" height="540" fill="url(#waves)" />
            <g transform={`translate(${370 * (1 - scale)} ${270 * (1 - scale)}) scale(${scale})`}>
              <path
                d={`M${mapX(towns[0].x)} ${mapY(towns[0].z)} Q540 300 ${mapX(towns[1].x)} ${mapY(towns[1].z)} T${mapX(towns[2].x)} ${mapY(towns[2].z)}`}
                fill="none"
                stroke="#b6a076"
                strokeDasharray="4 7"
                opacity=".4"
              />
              {towns.map((t, i) => (
                <g
                  className={`chart-island ${i === selected ? 'selected' : ''}`}
                  key={t.name}
                  role="button"
                  tabIndex={0}
                  aria-label={`Select ${t.name} Island`}
                  onClick={() => setSelected(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelected(i)
                    }
                  }}
                >
                  {contours[i].map((d, j) => (
                    <path
                      key={j}
                      d={d}
                      fill={j < 3 ? 'none' : ['#81927a', '#687d66', '#5d735f', '#536a56', '#485f50'][j - 3]}
                      stroke={j < 3 ? '#79968b' : '#b7b093'}
                      strokeWidth={j === 3 ? 1.4 : 0.7}
                      opacity={j < 3 ? 0.24 + j * 0.1 : 1}
                    />
                  ))}
                  <path d={contours[i][5]} fill="url(#mountains)" />
                  <circle
                    cx={mapX(t.x)}
                    cy={mapY(t.z)}
                    r={i === selected ? 10 : 7}
                    fill="#182c26"
                    stroke={i === selected ? '#eccb86' : '#b9bb9c'}
                  />
                  <path
                    d={`m${mapX(t.x)} ${mapY(t.z) - 4} 3 4 -3 4 -3-4Z`}
                    fill={i === selected ? '#eccb86' : '#c6c7ae'}
                  />
                  <text x={mapX(t.x)} y={mapY(t.z) + 24} textAnchor="middle" className="island-name">
                    {t.name}
                  </text>
                </g>
              ))}
              {waypoint && (
                <g pointerEvents="none">
                  <path
                    d={`M${mapX(journey.x)} ${mapY(journey.z)} L${mapX(waypoint.x)} ${mapY(waypoint.z)}`}
                    stroke="#e4c18a"
                    strokeWidth="1.3"
                    strokeDasharray="3 5"
                    opacity=".8"
                  />
                  <g transform={`translate(${mapX(waypoint.x)} ${mapY(waypoint.z)})`}>
                    <path d="m0-8 6 8-6 8-6-8Z" fill="#d3b582" stroke="#26382a" strokeWidth="1.5" />
                    <circle r="2" fill="#334232" />
                  </g>
                </g>
              )}
              <g transform={`translate(${mapX(journey.x)} ${mapY(journey.z)})`}>
                <circle r="9" fill="#e2ce96" opacity=".18" />
                <path
                  d="m0-7 5 11-5-2-5 2Z"
                  fill="#ffe3a0"
                  stroke="#172b24"
                  strokeWidth="1.2"
                  transform={`rotate(${(journey.yaw * 180) / Math.PI})`}
                />
              </g>
            </g>
          </svg>
          <div className="map-compass">
            <span>N</span>
            <Compass size={47} strokeWidth={0.8} />
          </div>
          <div className="map-bottom">
            <span>
              <Navigation size={12} fill="currentColor" />
              Your position
            </span>
            <div>
              <button
                aria-label="Zoom map out"
                disabled={scale <= 1}
                onClick={() => setScale(Math.max(1, scale - 0.2))}
              >
                -
              </button>
              <button
                aria-label="Zoom map in"
                disabled={scale >= 1.6}
                onClick={() => setScale(Math.min(1.6, scale + 0.2))}
              >
                +
              </button>
            </div>
          </div>
        </div>
        <aside className="atlas-detail" key={selected}>
          <img
            src={scenes[selected % 3].image}
            alt={scenes[selected % 3].alt}
            className="region-detail-art"
          />
          <div className="atlas-detail-body">
            <div className="eyebrow">
              <MapPin size={12} />
              Island 0{selected + 1}
            </div>
            <h2>{town.name}</h2>
            <h3>{town.title}</h3>
            <p>{town.story}</p>
            <div className="landmark-label">Choose landmark</div>
            <div className="landmark-options">
              {(
                [
                  { id: 'town', name: 'Village', Icon: Flag },
                  { id: 'pier', name: 'Pier', Icon: Anchor },
                  { id: 'shrine', name: 'Sun court', Icon: Sun },
                ] as const
              ).map(({ id, name, Icon }) => (
                <button key={id} className={kind === id ? 'active' : ''} onClick={() => setKind(id)}>
                  <Icon size={14} />
                  {name}
                </button>
              ))}
            </div>
            <button
              className="gold-button wide"
              onClick={() => onPin(pinned ? null : { site: selected, kind })}
            >
              {pinned ? <Check size={16} /> : <Waypoints size={16} />}
              {pinned ? 'Remove waypoint' : 'Set waypoint'}
            </button>
            <button className="quiet-button wide" disabled={!reachable} onClick={() => onTravel(selected)}>
              {reachable ? 'Travel to island' : 'Visit to unlock fast travel'}
              {reachable && <ArrowRight size={14} />}
            </button>
          </div>
        </aside>
      </div>
      <div className="page-footnote">
        <Emblem size={16} />
        Select an island on the chart to inspect its landmarks.
      </div>
    </main>
  )
}
