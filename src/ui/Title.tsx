import { useEffect, useRef, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  Map as MapIcon,
  Maximize,
  Minimize,
  Settings as Cog,
  Volume2,
  VolumeX,
  ShipWheel,
} from 'lucide-react'
import { CompassRose, Crest, Key, Rule, Sun, Wordmark } from './Ornaments'
import { ARMORY_MATERIALS } from './armory/art'
import './title-b.css'
import { islands, dist } from '@/game/world'
import { duration, type Journey } from '@/game/journey'
import { BUILD_NAME, VERSION } from '@/game/version'
import { devChrome } from '@/game/ui-rules'
import { sound } from '@/game/sound'
import type { Panel } from '@/game/simulation'

export type MenuCommand = Panel | 'continue' | 'new'
const vistas = [0, 3, 5, 6]
export function Emblem() {
  return (
    <div className="emblem" aria-label="Tideborn: Sovereign Isles">
      <div className="crest">
        <span />
        <Sun />
        <span />
      </div>
      <h1 aria-hidden="true">Tideborn</h1>
      <div className="subbrand">
        <Rule />
        <span>Sovereign Isles</span>
        <Rule reverse />
      </div>
      <small className="build">
        {VERSION}
        {devChrome(process.env.NODE_ENV) && ` · ${BUILD_NAME}`}
      </small>
    </div>
  )
}
export function Fireflies() {
  return (
    <div className="fireflies" aria-hidden="true">
      {Array.from({ length: 45 }, (_, n) => (
        <i
          key={n}
          style={{
            left: ((n * 7.39) % 58) + '%',
            top: 47 + ((n * 16.2) % 57) + '%',
            animationDelay: `-${n * 1.376}s`,
            animationDuration: `${6 + (n % 11)}s`,
            width: 1 + (n % 3),
            height: 1 + (n % 3),
          }}
        />
      ))}
    </div>
  )
}
// Mockup B save summary, one mono line: "Amana / Lv 14 / Sanctum Harbor / 6h 12m" (the nearest island is the place)
const summaryLine = (j: Journey) =>
  ['Amana', 'Lv ' + j.level, islands.reduce((a, b) => (dist(j, b) < dist(j, a) ? b : a)).name, duration(j.playtimeMs)].join(' / ')
// Time only for today's save, date and time for an older one
const stamp = (ms: number) =>
  new Date(ms).toLocaleString([], {
    ...(new Date(ms).toDateString() === new Date().toDateString() ? {} : { month: 'short', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  })
export function Front({
  hasJourney,
  savedAt = 0,
  soundOn,
  volume,
  action,
  toggle,
  full,
  fullscreen,
  active,
  saveError,
  journey,
}: {
  hasJourney: boolean
  savedAt?: number // ms timestamp of the last autosave, shown under Continue
  soundOn: boolean
  volume: number
  action: (command: MenuCommand) => void
  toggle: () => void
  full: () => void
  fullscreen: boolean
  active: boolean
  saveError: string
  journey?: Journey | null // the save slot: the Continue row shows its summary line (additive; without it the row shows the save time)
}) {
  const [selection, setSelection] = useState(0),
    [vista, setVista] = useState(0)
  const front = useRef<HTMLDivElement>(null)
  const [mx, setMx] = useState(0),
    [my, setMy] = useState(0)
  const entries: { command: MenuCommand; label: string; sub?: string; icon: typeof ShipWheel | typeof CompassRose }[] = [
    ...(hasJourney ? [{ command: 'continue' as const, label: 'Continue', icon: ShipWheel }] : []),
    { command: 'new', label: 'New Journey', icon: CompassRose },
    { command: 'atlas', label: 'World Atlas', sub: 'Free roam', icon: MapIcon },
    { command: 'codex', label: 'Codex', icon: BookOpen },
    { command: 'settings', label: 'Settings', icon: Cog },
  ]
  const set = (n: number) => {
    if (n !== selection) sound.play('hover')
    setSelection(n)
  }
  const flip = (dir: number) => {
    setVista((n) => (n + dir + vistas.length) % vistas.length)
    sound.play('select')
  }
  useEffect(() => {
    if (!active) return
    const keydown = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.repeat) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        flip(e.key === 'ArrowRight' ? 1 : -1)
        e.preventDefault()
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'w' || e.key === 's') {
        e.preventDefault()
        if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
        set((selection + (e.key === 'ArrowUp' || e.key === 'w' ? -1 : 1) + entries.length) % entries.length)
      }
      if (e.key === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
        e.preventDefault()
        action(entries[selection].command)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })
  const scene = islands[vistas[vista]]
  return (
    <section
      className={'front ' + (hasJourney ? 'returning' : '')}
      ref={front}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse' && active) {
          setMx((e.clientX / innerWidth - 0.5) * -8)
          setMy((e.clientY / innerHeight - 0.5) * -6)
        }
      }}
    >
      {devChrome(process.env.NODE_ENV) && (
        <Link href="/" className="campaign-hub-link"><ChevronLeft size={14} /> Playtest Lab</Link>
      )}
      <div className="panorama" style={{ transform: `translate3d(${mx}px,${my}px,0)` }}>
        {vistas.map((id, k) => (
          <div
            key={id}
            className={'vista vista-' + k + (k === vista ? ' visible-vista' : '')}
            style={{ backgroundImage: `url(${islands[id].image})` }}
          />
        ))}
      </div>
      <div className="front-light" />
      <div className="front-veil" />
      <Fireflies />
      <div className="title-column">
        <Emblem />
        <div className="b-only b-brand">
          <Crest />
          <Wordmark />
          <small className="b-build">
            {VERSION}
            {devChrome(process.env.NODE_ENV) && ` · ${BUILD_NAME}`}
          </small>
        </div>
        <nav
          className="choices"
          aria-label="Main menu"
          style={{ '--b-leather': `url(${ARMORY_MATERIALS.leatherDark})` } as CSSProperties}
        >
          {entries.map(({ command, label, sub, icon: Icon }, idx) => (
            <button
              key={command}
              type="button"
              onMouseEnter={() => set(idx)}
              onFocus={() => set(idx)}
              onClick={() => action(command)}
              className={'choice' + (idx === selection ? ' chosen' : '') + (idx === 0 ? ' b-primary' : '')}
            >
              <span className="brush" />
              <span className="choice-icon">
                <Icon />
              </span>
              <span className="choice-label">
                {label}
                {sub && <small className="choice-sub">{sub}</small>}
                {command === 'continue' && savedAt > 0 && (
                  <small className="last-saved" title={'Last saved ' + stamp(savedAt)}>
                    {journey ? summaryLine(journey) : 'Last saved ' + stamp(savedAt)}
                  </small>
                )}
              </span>
              <span className="choice-arrow">
                <i />
              </span>
            </button>
          ))}
        </nav>
      </div>
      <div className="front-tools">
        <button
          className="circle"
          aria-label={soundOn && volume ? 'Mute sound' : 'Enable sound'}
          title={soundOn && volume ? 'Mute sound' : 'Enable sound'}
          onClick={toggle}
        >
          {soundOn && volume ? <Volume2 /> : <VolumeX />}
        </button>
        <button
          type="button"
          className="circle"
          title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          onClick={full}
        >
          {fullscreen ? <Minimize /> : <Maximize />}
        </button>
      </div>
      <div className="front-hints">
        <span>
          <Key>
            <ArrowUp />
          </Key>
          <Key>
            <ArrowDown />
          </Key>
          <Key>W</Key>
          <Key>S</Key>
          Navigate
        </span>
        <span>
          <Key>
            <CornerDownLeft />
          </Key>
          Select
        </span>
        <span className="b-only">
          <Key>
            <ChevronLeft />
          </Key>
          <Key>
            <ChevronRight />
          </Key>
          Vista
        </span>
      </div>
      <div className="vista-control" aria-label="Island vistas">
        <button aria-label="Previous vista" onClick={() => flip(-1)}>
          <ChevronLeft />
        </button>
        <div className="vista-name" aria-live="polite">
          <div className="vista-text" key={vista}>
            {scene.name}
            <i /> {scene.epithet}
          </div>
          <div className="vista-dots">
            {vistas.map((v, i) => (
              <button
                key={v}
                aria-label={'Show ' + islands[v].name}
                aria-pressed={i === vista}
                onClick={() => {
                  setVista(i)
                  sound.play('hover')
                }}
              >
                <i />
                <span className="b-only b-vn">{i + 1}</span>
              </button>
            ))}
          </div>
        </div>
        <button aria-label="Next vista" onClick={() => flip(1)}>
          <ChevronRight />
        </button>
      </div>
      {saveError && <div className="slot-issue">{saveError}</div>}
    </section>
  )
}
