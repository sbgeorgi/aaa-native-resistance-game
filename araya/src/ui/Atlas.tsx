import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type Point, type Town, outline, rng, skerries, TAU, towns, world } from '../game/geography'
import { freed, type Save } from '../game/state'
import { sound } from '../game/sound'
import { Back, Heading, Screen } from './Panels'
import { Glyph } from './Emblems'

function shoreline(town: Town) {
  const points = []
  for (let i = 0; i < 148; i++) {
    const { x, z } = outline(town, (i * TAU) / 148)
    points.push(`${x.toFixed(2)},${z.toFixed(2)}`)
  }
  return points.join(' ')
}

const coord = (p: Point) => `translate(${p.x} ${p.z})`
const shores = towns.map(shoreline)
const settlements = towns.map((t) => world(t, 0, -23))

function Chart() {
  const rand = rng(4466)
  return (
    <g aria-hidden="true">
      <defs>
        <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M0 24V0H24" fill="none" stroke="#fff0be" opacity=".17" strokeWidth=".56" />
        </pattern>
        <radialGradient id="land">
          <stop offset=".22" stopColor="#55644a" />
          <stop offset=".81" stopColor="#a59a63" />
          <stop offset="1" stopColor="#d4bc87" />
        </radialGradient>
      </defs>
      <rect x="-240" y="-240" width="480" height="480" fill="url(#grid)" />
      <g stroke="#e3c58d" strokeWidth=".37" opacity=".34" fill="none">
        {[55, 95, 135, 175, 215].map((r) => (
          <circle key={r} r={r} />
        ))}
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d="M0 -235V235" transform={`rotate(${15 * i})`} />
        ))}
      </g>
      {skerries.map(([x, z, r], i) => (
        <g transform={`translate(${x} ${z})`} key={i}>
          <path
            d={
              Array.from(
                { length: 24 },
                (_, j) =>
                  `${j ? 'L' : 'M'}${Math.cos((j * TAU) / 24) * r * (0.6 + rand() * 0.43)} ${Math.sin((j * TAU) / 24) * r * (0.6 + rand() * 0.43)}`,
              ).join(' ') + ' Z'
            }
            fill="#958964"
            stroke="#dac494"
            strokeWidth="1"
          />
        </g>
      ))}
      {towns.map((t, i) => (
        <g key={t.name}>
          <polygon
            points={shores[i]}
            stroke="#76bdab"
            strokeWidth="11"
            strokeLinejoin="round"
            opacity=".21"
          />
          <polygon
            points={shores[i]}
            stroke="#b6d2ae"
            strokeWidth="4.8"
            strokeLinejoin="round"
            opacity=".47"
          />
          <polygon points={shores[i]} stroke="#f5daa0" strokeWidth="1.2" fill="url(#land)" />
          {[0.915, 0.823, 0.736, 0.622, 0.585].map((s) => (
            <polygon
              key={s}
              transform={`translate(${t.x * (1 - s)} ${t.z * (1 - s)}) scale(${s})`}
              points={shores[i]}
              stroke="#3e4836"
              strokeWidth=".6"
              opacity=".54"
              fill="none"
            />
          ))}
          {Array.from({ length: 28 }, (_, j) => {
            const p = world(t, (rand() - 0.5) * 50, rand() * 29 + 2)
            return (
              <g
                key={j}
                transform={coord(p) + ` scale(${0.71 + rand() * 0.428})`}
                fill="#5b6343"
                stroke="#343e2e"
                strokeWidth=".82"
              >
                <path d="M-5 4L0 -6L6 4M-3 2L0 -5L2 0M-2 3L1 -1L3 2" />
              </g>
            )
          })}
          <g transform={coord(world(t, t.court.x, t.court.z))} fill="none" stroke="#fff1c6" strokeWidth="1.2">
            <circle r="4" />
            <path d="M0 -7V7M-7 0H7" />
          </g>
        </g>
      ))}
      <g transform="translate(-149 -137)" stroke="currentColor" fill="none" strokeWidth=".69">
        <circle r="16" />
        <circle r="12" />
        {Array.from({ length: 8 }, (_, i) => (
          <path
            key={i}
            d="M-2 -4L0 -20L2 -4Z"
            transform={`rotate(${45 * i}) scale(${i % 2 ? 0.6 : 1})`}
            fill={i % 2 ? 'none' : 'currentColor'}
          />
        ))}
        <text y="-24" textAnchor="middle" fontSize="9" stroke="none" fill="currentColor">
          N
        </text>
      </g>
    </g>
  )
}

type MapProps = {
  exit: () => void
  state: Save | null
  playing: boolean
  track: (i: number) => void
  travel: (i: number) => void
}

export function Atlas({ exit, state: s, playing, track, travel }: MapProps) {
  const [index, setIndex] = useState(s?.waypoint ?? s?.goal ?? 0)
  const chart = useMemo(() => <Chart />, [])
  const t = towns[index]
  const safe = (i: number) => !!s && freed(s, i)
  const select = (j: number) => {
    setIndex((j + towns.length) % towns.length)
    sound.play('move')
  }
  useEffect(() => {
    const switchTown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') select(index + 1)
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') select(index - 1)
    }
    window.addEventListener('keydown', switchTown)
    return () => window.removeEventListener('keydown', switchTown)
  })
  return (
    <Screen className="atlas">
      <div className="map-info">
        <Heading title="World Map" />
        <div className="total">{towns.filter((_, i) => safe(i)).length} of 3 villages secured</div>
        <div className="town-select flex justify-between items-center gap-5">
          <h3>{t.name}</h3>
          <div className="flex gap-2">
            <button aria-label="Previous village" onClick={() => select(index - 1)}>
              <ChevronLeft />
            </button>
            <button aria-label="Next village" onClick={() => select(index + 1)}>
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className={`status ${safe(index) ? 'safe' : ''}`}>
          {safe(index) ? 'Secured' : 'Under invasion'}
        </div>
        <p>{t.lore}</p>
        <div className="location-info">
          <div className="flex justify-between">
            <span>Invaders repelled</span>
            <span>
              {s?.defeated[index].length || 0} / {t.raiders.length}
            </span>
          </div>
          <div className="flex justify-between">
            <span>{t.ruin}</span>
            <span>{s?.restored[index] ? 'Awakened' : 'Dormant'}</span>
          </div>
        </div>
        {playing && (
          <div className="route-actions flex items-center gap-5 flex-wrap">
            <button type="button" className="action" onClick={() => track(index)}>
              <Glyph />
              Set waypoint
            </button>
            {safe(index) && (
              <button onClick={() => travel(index)} className="quiet">
                Fast travel
              </button>
            )}
          </div>
        )}
      </div>
      <div className="chart">
        <svg className="w-full h-full" viewBox="-208 -190 416 380" aria-label="The Araya archipelago">
          {chart}
          {s && (
            <g>
              <path
                d={`M${s.hero.x},${s.hero.z}L${settlements[index].x},${settlements[index].z}`}
                stroke="#ffe3a8"
                strokeWidth="1"
                strokeDasharray="3 4"
                opacity=".9"
              />
              {s.fleet.map((b, i) => (
                <g
                  key={i}
                  transform={coord(b) + ` rotate(${(b.yaw * 180) / Math.PI})`}
                  fill="#ffeccc"
                  opacity=".96"
                >
                  <path d={b.kind === 'galleon' ? 'M0 -6L2 -2L2 5H-2V-2Z' : 'M0 -4L1.4 0L0 4L-1.4 0Z'} />
                </g>
              ))}
            </g>
          )}
          {towns.map((town, i) => (
            <g
              key={town.name}
              className={`town-pin ${i === index ? 'selected' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={town.name}
              onClick={() => select(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') select(i)
              }}
              transform={coord(settlements[i])}
            >
              <circle r="22" fill="transparent" />
              {i === index && <circle r="12.45" fill="none" stroke="#ffe3a1" strokeWidth="1" />}
              <path
                d="M0 -10L10 0L0 10L-10 0Z"
                stroke="#fff1c5"
                strokeWidth="1.2"
                fill={safe(i) ? '#257f70' : '#972f1b'}
              />
              <path d="M0 -6L6 0L0 6L-6 0Z" fill="#fff6d6" />
              <text
                y="-17"
                textAnchor="middle"
                fontSize="13"
                fill="#fff1ca"
                strokeLinejoin="round"
                stroke="#182321"
                strokeWidth="3"
                paintOrder="stroke"
              >
                {town.name}
              </text>
            </g>
          ))}
          {s && (
            <path
              d="M0 -8L5 6L0 3L-5 6Z"
              fill="#5df5f0"
              stroke="#0a302f"
              strokeWidth="1.25"
              transform={coord(s.hero) + ` rotate(${(s.hero.yaw * 180) / Math.PI})`}
              pointerEvents="none"
            />
          )}
        </svg>
      </div>
      <div className="map-back">
        <Back exit={exit} />
      </div>
    </Screen>
  )
}
