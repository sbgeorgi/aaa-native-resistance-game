import { useState, type KeyboardEvent } from 'react'
import { Anchor, Check, House, Navigation } from 'lucide-react'
import {
  isFree,
  nearest,
  pinPosition,
  radius,
  rand,
  tau,
  towns,
  world,
  type Journey,
  type Pin,
} from '../game/world'
import { sound } from '../game/sound'
import { Back } from './Menus'
import { Sun } from './Ornaments'

const coastlines = towns.map((town, i) => {
  const rng = rand(345 + i)
  return Array.from({ length: 180 }, (_, j) => {
    const a = (j * tau) / 180,
      r = radius(i, a) + rng() * 3 - 1.5
    const p = world(i, Math.cos(a) * r, Math.sin(a) * r)
    return [p.x - town.x, p.z - town.z].join(',')
  }).join(' ')
})

function IslandMark({
  i,
  journey,
  selected,
  choose,
}: {
  i: number
  journey: Journey
  selected: boolean
  choose: () => void
}) {
  const t = towns[i],
    village = pinPosition({ site: i, kind: 'town' }),
    shrine = pinPosition({ site: i, kind: 'shrine' })
  const position = `translate(${t.x} ${t.z})`
  const free = isFree(journey, i)
  const rng = rand(8171 + i * 8)
  const textY = 100
  const press = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      choose()
    }
  }
  return (
    <g
      className={`map-island ${selected ? 'marked' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={t.name}
      onKeyDown={press}
      onClick={choose}
    >
      <g transform={position}>
        {[1.31, 1.218, 1.13, 1.068].map((s, j) => (
          <polygon
            key={j}
            transform={`scale(${s})`}
            points={coastlines[i]}
            stroke="#d2bf98"
            fill={j === 3 ? '#0f726e6e' : 'none'}
            opacity={0.22 + j * 0.109}
            strokeWidth=".66"
          />
        ))}
        <polygon
          className="coastline"
          points={coastlines[i]}
          fill="url(#paper)"
          stroke="#efd390"
          strokeWidth="1.277"
        />
        <polygon
          transform="scale(.938)"
          points={coastlines[i]}
          fill="none"
          stroke="#6b542f"
          strokeWidth=".86"
          strokeDasharray="1 1.3"
        />
        {Array.from({ length: 39 }, (_, j) => {
          const a = rng() * tau,
            r = rng() * 47,
            x = Math.cos(a) * r,
            z = Math.sin(a) * r
          return (
            <path
              key={j}
              transform={`translate(${x} ${z}) scale(${rng() + 0.42})`}
              d="M-2 4l2-8 2 8zm2 0V6"
              fill="#52634c"
              opacity=".8"
            />
          )
        })}
        {Array.from({ length: 11 }, (_, j) => {
          const x = rng() * 56 - 35,
            z = j * 6 - 28
          return (
            <path
              key={j}
              transform={`translate(${x} ${z}) scale(${rng() + 0.74})`}
              d="M-11 5L0-9 12 6l-13-4zm13-8 2 6m1-2 2 3"
              fill="#d3b786"
              stroke="#6b573b"
              strokeWidth=".85"
            />
          )
        })}
        <text x="0" y={textY} textAnchor="middle" className="chart-name">
          {t.name}
        </text>
      </g>
      <g transform={`translate(${shrine.x} ${shrine.z})`}>
        <path d="M-8 6v-3h3V0h3v-4h4v4h3v3h3v3Z" fill="#765637" />
      </g>
      <g transform={`translate(${village.x} ${village.z})`}>
        <path
          d="M0 -14L12 0L0 14L-12 0Z"
          fill={free ? '#176960' : '#972c21'}
          stroke="#ffe7ab"
          strokeWidth="1.28"
        />
        <path d={free ? 'M-5 -1l4 4 6-6' : 'M0-6v8m0 2v2'} fill="none" stroke="#ffe9c2" strokeWidth="2" />
      </g>
    </g>
  )
}

interface ChartProps {
  back: () => void
  journey: Journey
  playing: boolean
  onPin: (p: Pin | null) => void
}
export default function Chart({ back, journey, playing, onPin }: ChartProps) {
  const [site, select] = useState(journey.pin?.site ?? nearest(journey))
  const town = towns[site]
  const [kind, setKind] = useState<Pin['kind']>(journey.pin?.kind ?? 'town')
  const marked = journey.pin?.site === site && journey.pin.kind === kind
  const marker = pinPosition({ site, kind })
  const choose = (i: number) => {
    sound.play('select')
    select(i)
    setKind('town')
  }
  return (
    <section className="chart-screen">
      <Back action={back} />
      <div className="chart-main">
        <div className="chart-copy">
          <div className="chart-heading">World map</div>
          <h2>{town.name}</h2>
          <div className="chart-kicker">{town.title}</div>
          <p>{town.story}</p>
          <div className="status-line">
            <i className={isFree(journey, site) ? 'safe' : ''} />
            {isFree(journey, site) ? 'Free' : 'Under invasion'}
            <span />
            {journey.shrines[site] ? 'Sun stone awake' : 'Dormant sun stone'}
          </div>
          {playing ? (
            <>
              <div className="route-choices subnav">
                {(['town', 'pier', 'shrine'] as const).map((k, i) => (
                  <button
                    key={k}
                    aria-pressed={kind === k}
                    onClick={() => {
                      sound.play('hover')
                      setKind(k)
                    }}
                  >
                    {[<House />, <Anchor />, <Sun />][i]}
                    {['Village', 'Pier', 'Ruins'][i]}
                  </button>
                ))}
              </div>
              <button className="route" onClick={() => onPin(marked ? null : { site, kind })}>
                {marked ? <Check /> : <Navigation />}
                {marked ? 'Clear waypoint' : 'Set waypoint'}
              </button>
            </>
          ) : (
            <div className="chart-choose">Select an island to explore its story</div>
          )}
        </div>
        <svg className="map-drawing" viewBox="-254 -308 582 543" aria-label="Map of the three islands">
          <defs>
            <pattern id="paper" patternUnits="userSpaceOnUse" x="-84" y="-84" width="168" height="168">
              <image href="/art/leaf.jpg" width="168" height="168" opacity=".91" />
            </pattern>
          </defs>
          <path
            d="M-70 -145Q-63 -41 -46 75Q42 -109 162 -62Q12 -58 -79 -165"
            stroke="#c59b5c"
            strokeWidth="1.2"
            fill="none"
            strokeDasharray="4 4"
          />
          {towns.map((town, i) => (
            <IslandMark key={town.name} i={i} journey={journey} selected={site === i} choose={() => choose(i)} />
          ))}
          {playing && (
            <g className="chart-track">
              <path
                d={`M${journey.x} ${journey.z}L${marker.x} ${marker.z}`}
                stroke="#ffe3a3"
                fill="none"
                strokeWidth="1.4"
                strokeDasharray="3 5"
              />
              <circle cx={marker.x} cy={marker.z} r="15" stroke="#fee5a5" strokeWidth="1.8" fill="none" />
              <g transform={`translate(${journey.x} ${journey.z}) rotate(${(journey.yaw * 360) / tau})`}>
                <path d="M0 -12L8 9 0 5 -8 9Z" fill="#73efe2" stroke="#083235" strokeWidth="1.72" />
              </g>
            </g>
          )}
        </svg>
      </div>
    </section>
  )
}
