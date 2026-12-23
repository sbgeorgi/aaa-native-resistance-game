import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  Anchor,
  Archive,
  ChevronDown,
  CircleDot,
  Compass,
  Crosshair,
  Flag,
  Landmark,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Waves,
} from 'lucide-react'
import { EXTENT, LIMIT, clamp, dist, islands, nearSite, outpost, place, temple, type Point } from '@/game/world'
import { courtFlags, freeFlags, has, landFloor, routeTo, target } from '@/game/journey'

import { wildCache, header } from '@/game/places'
import { landBand } from '@/game/patrols'
import { CompassRose, GoldDiamond } from './Ornaments'
import { scaleLabel, travelReason } from '@/game/ui-rules'
import type { PanelProps } from './Panels'
import { GROUPS, pinClass, pinGroup, places, type PinGroup } from './hud/view'
import { DelveMap, roman } from './delve/DelveMap'
import { Held } from './delve/Boon'
import { delveAl } from '@/game/delve/rules'

const chart = (p: Point) => ({ left: `${50 + (100 * p.x) / EXTENT}%`, top: `${50 + (100 * p.z) / EXTENT}%` })
export function Atlas({ sea, setSea, ...props }: PanelProps & { sea: boolean; setSea: (on: boolean) => void }) {
  const run = props.game?.sim.delve?.run
  return props.game?.sim.delve && !sea ? (
    <div className="delve-chart-frame">
      <button type="button" className="chart-sea" onClick={() => setSea(true)}>
        World Atlas
      </button>
      <DelveMap sim={props.game.sim} big />
      {run && <Held run={run} al={delveAl(props.game.sim.j, run.depth)} />}
    </div>
  ) : (
    <WorldAtlas {...props} />
  )
}
function WorldAtlas({ j, game, close, refresh, note }: PanelProps) {
  const [site, setSite] = useState(
    j?.cave != null && j.cave >= 0 ? j.cave : j ? Math.min(25, nearSite(j).id) : 0,
  )
  const [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [custom, setCustom] = useState<(Point & { label?: string; hamlet?: string }) | null>(null),
    [hidden, setHidden] = useState<PinGroup[]>([])
  const ref = useRef<HTMLDivElement>(null),
    pointers = useRef(new Map<number, Point>()),
    pinch = useRef<{ d: number; zoom: number } | null>(null),
    drag = useRef<{ x: number; y: number; dx: number; dy: number; moved: boolean }>({
      x: 0,
      y: 0,
      dx: 0,
      dy: 0,
      moved: false,
    })
  const a = islands[site],
    goal = j ? target(j) : undefined,
    here = j?.cave != null && j.cave < 0 ? j : place(j?.cave ?? 0, 0, 40)
  const freed = j && has(j, freeFlags[site] ?? 'never'),
    seen = j?.discovered.includes(site),
    busy = game?.sim.inBattle || game?.sim.below
  const canPin = !!game && !busy
  const travel = j
    ? game && !game.sim.living ? 'Finish this first.' : travelReason(site, !!seen, !!freed, (site === 0 && has(j, 'court_aroa')) || has(j, courtFlags[site] ?? 'never'))
    : ''
  const chosen = (p: Point, label: string) => {
    if (j && canPin) {
      routeTo(j, p, label)
      refresh()
      close()
    }
  }
  const magnify = (value: number, center?: Point) => {
    const n = clamp(value, 1, 3.6)
    setZoom(n)
    const el = ref.current
    if (!el) return
    if (n === 1) setPan({ x: 0, y: 0 })
    else if (center)
      setPan({ x: (-center.x * n * el.offsetWidth) / EXTENT, y: (-center.z * n * el.offsetHeight) / EXTENT })
    else setPan({ x: (pan.x * n) / zoom, y: (pan.y * n) / zoom })
  }
  // The map opens on the hero, not on the whole sea
  useLayoutEffect(() => {
    if (game && j) magnify(1.8, here)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const pins = game ? places(game.sim, site) : [],
    groups = (Object.keys(GROUPS) as PinGroup[]).filter((g) => pins.some((p) => pinGroup(p.kind) === g))
  const pick = (n: number) => {
    setSite(n)
    setCustom(null)
    if (zoom > 1.65) magnify(zoom, islands[n])
  }
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, z: e.clientY })
    drag.current = { x: e.clientX, y: e.clientY, dx: pan.x, dy: pan.y, moved: pointers.current.size > 1 }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { d: Math.hypot(a.x - b.x, a.z - b.z) || 1, zoom }
    }
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, z: e.clientY })
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      magnify((pinch.current.zoom * Math.hypot(a.x - b.x, a.z - b.z)) / pinch.current.d)
      return
    }
    const r = drag.current,
      dx = e.clientX - r.x,
      dy = e.clientY - r.y
    if (Math.hypot(dx, dy) > 5) r.moved = true
    const limit = (ref.current?.offsetWidth || 400) * (0.54 * zoom - 0.35)
    if (r.moved) setPan({ x: clamp(dx + r.dx, -limit, limit), y: clamp(dy + r.dy, -limit, limit) })
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || drag.current.moved || !ref.current) return
    const rect = ref.current.getBoundingClientRect(),
      p = {
        x: clamp(((e.clientX - rect.x) / rect.width - 0.5) * EXTENT, -LIMIT, LIMIT),
        z: clamp(((e.clientY - rect.y) / rect.height - 0.5) * EXTENT, -LIMIT, LIMIT),
      }
    const nearest = nearSite(p)
    const onIsle = nearest.id < 26 && dist(p, nearest) < Math.max(62 / zoom, nearest.rx * 1.15)
    // A first tap picks an island; a tap on the picked one sets a pin on its ground
    if (onIsle && (nearest.id !== site || !canPin)) {
      setSite(nearest.id)
      setCustom(null)
    } else if (canPin) setCustom(p)
    else if (nearest.id < 26) setSite(nearest.id)
  }
  const toggleTravel = () => {
    if (!game || !j) return
    game.sim.travel(site)
    refresh()
    close()
  }
  return (
    <div className={'atlas-content' + (!game ? ' atlas-preview' : '')}>
      <div
        className="chart-clip"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={(e) => {
          // a cancelled touch must not stay counted, or the next one-finger drag would pinch
          pointers.current.delete(e.pointerId)
          pinch.current = null
          drag.current.moved = true
        }}
        onWheel={(e) => magnify(zoom - Math.sign(e.deltaY) * 0.25)}
      >
        <div
          ref={ref}
          className="chart"
          style={{ transform: `translate3d(${pan.x}px,${pan.y}px,0) scale(${zoom})` }}
        >
          <div className="grid-overlay" />
          <div className="chart-line" />
          <CompassRose className="chart-rose" />
          {[
            [17, 49, 'Western Crossing'],
            [73, 50, 'Windward Passage'],
            [66, 81, 'Southern Reefs'],
            [55, 10, 'Outer Trench'],
          ].map(([x, y, text]) => (
            <div key={text} className="sea-name" style={{ top: y + '%', left: x + '%' }}>
              {text}
            </div>
          ))}
          {j && j.cave < 0 && goal && (
            <svg className="route-line" viewBox={`${-EXTENT / 2} ${-EXTENT / 2} ${EXTENT} ${EXTENT}`}>
              <path
                d={`M${j.x} ${j.z}L${goal.x} ${goal.z}`}
                stroke="#ffda87"
                strokeWidth="4"
                strokeDasharray="9 12"
              />
            </svg>
          )}
          {islands.slice(0, 26).map((s, i) => (
            <button
              key={s.name}
              aria-label={s.name}
              onClick={() => pick(i)}
              className={`island-label${site === i && !custom ? ' selected' : ''}${i > 7 ? ' wild' : ''}`}
              style={{ ...chart(s), scale: 1 / Math.sqrt(zoom) }}
            >
              <span>
                {i < 8 ? (
                  j && has(j, freeFlags[i] || 'never') ? (
                    <Flag size={14} />
                  ) : (
                    <Landmark size={14} />
                  )
                ) : (
                  <GoldDiamond size={9} />
                )}
                {!!j?.delve?.best[i] && (
                  <b className="depth-badge" title={`Deepest depth ${roman(j.delve.best[i])}`}>
                    {roman(j.delve.best[i])}
                  </b>
                )}
              </span>
              {(i < 8 || zoom > 1.8 || site === i) && <em>{s.name}</em>}
            </button>
          ))}
          {pins
            .filter((p) => !hidden.includes(pinGroup(p.kind)))
            .map((p) => (
              <button
                key={p.id}
                className="chart-pin"
                aria-label={`${p.label}, ${p.state}`}
                title={`${p.label} · ${p.state}`}
                style={{ ...chart(p), scale: 1 / zoom }}
                onClick={() => setCustom({ x: p.x, z: p.z, label: p.label, hamlet: p.kind === 'hamlet' && j?.found.includes(p.id) ? p.id : undefined })}
              >
                <i className={pinClass(p)} style={{ backgroundColor: p.color }} />
              </button>
            ))}
          {j && (
            <i className="player-on-chart" style={chart(here)}>
              <Navigation style={{ rotate: `${j.yaw - Math.PI / 4}rad` }} />
            </i>
          )}
          {j && goal && j.cave < 0 && (
            <span className="waypoint" style={chart(goal)}>
              <CircleDot />
            </span>
          )}
          {custom && (
            <span className="waypoint custom" style={chart(custom)}>
              <MapPin />
            </span>
          )}
        </div>
        {groups.length > 0 && (
          <div className="chart-legend" role="group" aria-label="Show on map">
            {groups.map((g) => (
              <button
                key={g}
                aria-pressed={!hidden.includes(g)}
                onClick={() => setHidden(hidden.includes(g) ? hidden.filter((v) => v !== g) : [...hidden, g])}
              >
                <i className={`mark g-${g}`} />
                {GROUPS[g]}
              </button>
            ))}
          </div>
        )}
        <div className="polar">
          N<CompassRose />
        </div>
        <div className="zoom-controls">
          <button aria-label="Zoom in" disabled={zoom >= 3.6} onClick={() => magnify(zoom + 0.48)}>
            <Plus />
          </button>
          <button aria-label="Zoom out" disabled={zoom <= 1} onClick={() => magnify(zoom - 0.48)}>
            <Minus />
          </button>
          <button aria-label="Center map" onClick={() => magnify(1)}>
            <Crosshair />
          </button>
        </div>
        <div className="chart-scale">
          {scaleLabel(zoom)}
          <i />
        </div>
      </div>
      <aside className="chart-side">
        <div className="atlas-card" key={custom ? 'waypoint' : site}>
          <div
            className="isle-pic"
            style={{ backgroundImage: `linear-gradient(0deg,#0b0806e6,transparent 60%),url(${a.image})` }}
          >
            <span>
              {custom
                ? dist(custom, a) < a.rx * 1.15
                  ? a.name
                  : 'Uncharted waters'
                : seen
                  ? 'Discovered'
                  : site < 8
                    ? 'Sovereign Isles'
                    : 'Outer isles'}{' '}
              <i /> {custom ? '' : String(site + 1).padStart(2, '0')}
            </span>
          </div>
          <div className="atlas-body">
            <div className="select-map">
              <select value={site} aria-label="Inspect island" onChange={(e) => pick(Number(e.target.value))}>
                {islands.slice(0, 26).map((s) => (
                  <option key={s.name} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
            <h3>{custom ? 'Chart a waypoint' : a.epithet}</h3>
            <p>
              {custom
                ? (custom.label ?? 'Place a waypoint here, or choose a different point on the chart.')
                : a.description}
            </p>
            {!custom && (
              <div className="mini-features">
                {site < 8 ? (
                  <>
                    <span>
                      <Anchor />
                      Harbor
                    </span>
                    <span>
                      <Landmark />
                      {header(site)}
                    </span>
                    <span>
                      <Crosshair />
                      Level {landBand(j?.tide.tier ?? 0, site, j?.tide.depth, j ? landFloor(j) : 0).join('–')}
                    </span>
                  </>
                ) : (
                  <span>
                    <Archive />
                    {j && has(j, 'cargo_' + (site - 8)) ? 'Cargo found' : 'Flotilla cargo'}
                  </span>
                )}
              </div>
            )}
            {site < 8 && !custom && <small className="terrain-label">Relief · {a.source}</small>}
            <div className="card-actions">
              {game && j ? (
                <>
                  {busy ? (
                    <span>
                      {game.sim.below
                        ? 'Return to the surface to chart a course.'
                        : 'Finish the encounter to travel.'}
                    </span>
                  ) : (
                    <>
                      <button
                        className="primary"
                        onClick={() =>
                          chosen(
                            custom || (site < 8 ? place(site, 0, 20) : wildCache(site)),
                            custom ? (custom.label ?? 'Custom waypoint') : a.name + ' · ' + (site < 8 ? 'Harbor' : 'Cargo'),
                          )
                        }
                      >
                        <MapPin />
                        Place waypoint
                      </button>
                      {custom?.hamlet && (
                        <button
                          className="secondary"
                          disabled={!game.sim.living}
                          onClick={() => {
                            if (!game.sim.travelTo(custom.hamlet!)) return
                            refresh()
                            close()
                          }}
                        >
                          <Waves />
                          Fast travel
                        </button>
                      )}
                      {!custom && (
                        <button
                          className="secondary"
                          onClick={toggleTravel}
                          disabled={!!travel}
                          title={travel || undefined}
                        >
                          <Waves />
                          {travel ? (
                            <span className="btn-two">
                              Fast travel
                              <small>{travel}</small>
                            </span>
                          ) : (
                            'Fast travel'
                          )}
                        </button>
                      )}
                      {!custom && site < 8 && (
                        <div className="mini-actions">
                          <button
                            onClick={() =>
                              chosen(
                                site === 0 ? place(0, -36, 42) : { ...temple(site), z: temple(site).z - 13 },
                                header(site),
                              )
                            }
                          >
                            Mark temple
                          </button>
                          {site < 6 && (
                            <button
                              onClick={() =>
                                chosen(
                                  outpost(site, !has(j, `outpost_${site * 2}_free`) ? 0 : 1),
                                  'Watch camp',
                                )
                              }
                            >
                              Mark watch
                            </button>
                          )}
                        </div>
                      )}
                      {j.pin && (
                        <button
                          className="subtle-link"
                          onClick={() => {
                            game.sim.followStory(false)
                            refresh()
                            note('Tracking the main story.')
                          }}
                        >
                          Clear waypoint
                        </button>
                      )}
                    </>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      </aside>
    </div>
  )
}
