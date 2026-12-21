import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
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
import { CompassRose, Frame, Key } from './Ornaments'
import { Wordmark } from './Wordmark'
import { uiAttr } from './direction'
import './shell-a.css'
import { islands } from '@/game/world'
import { duration, readSlot } from '@/game/journey'
import { defaults } from '@/game/catalog'
import { BUILD_NAME, VERSION } from '@/game/version'
import { devChrome } from '@/game/ui-rules'
import { sound } from '@/game/sound'
import type { Panel } from '@/game/simulation'

export type MenuCommand = Panel | 'continue' | 'new'
const vistas = [0, 3, 5, 6]
export function Emblem() {
  return (
    <div className="emblem">
      <h1>
        <Wordmark />
      </h1>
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
      {Array.from({ length: 36 }, (_, n) => (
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
}) {
  const [selection, setSelection] = useState(0),
    [vista, setVista] = useState(0)
  const front = useRef<HTMLDivElement>(null)
  const [mx, setMx] = useState(0),
    [my, setMy] = useState(0)
  // The saved character for the Continue plate (the page passes only savedAt). Wire can hand the journey down instead of re-reading the slot.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- savedAt marks a fresh autosave, so the line re-reads the slot
  const save = useMemo(() => (hasJourney ? readSlot(defaults).journey : null), [hasJourney, savedAt])
  const entries: { command: MenuCommand; label: string; icon: typeof ShipWheel | typeof CompassRose }[] = [
    ...(hasJourney ? [{ command: 'continue' as const, label: 'Continue', icon: ShipWheel }] : []),
    { command: 'new', label: 'New Journey', icon: CompassRose },
    { command: 'atlas', label: 'World Atlas · Free roam', icon: MapIcon },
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
      {...uiAttr('title')}
      className={'front ' + (hasJourney ? 'returning' : '')}
      ref={front}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse' && active) {
          setMx((e.clientX / innerWidth - 0.5) * -16)
          setMy((e.clientY / innerHeight - 0.5) * -12)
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
        <Frame className="menu-plate">
          <nav className="choices" aria-label="Main menu">
            {entries.map(({ command, label, icon: Icon }, idx) => (
              <button
                key={command}
                type="button"
                onMouseEnter={() => set(idx)}
                onFocus={() => set(idx)}
                onClick={() => action(command)}
                className={'choice' + (idx === selection ? ' chosen' : '') + (idx === 0 ? ' lead a-btn primary' : '')}
              >
                <span className="choice-icon">
                  <Icon />
                </span>
                <span className="choice-label">
                  {label.split(' · ')[0]}
                  {label.includes(' · ') && <small className="choice-sub"> {label.split(' · ')[1]}</small>}
                  {command === 'continue' && save && (
                    <small className="save-line">
                      Amana · Lv {save.level} · {islands[save.home]?.name} · {duration(save.playtimeMs)}
                    </small>
                  )}
                  {command === 'continue' && savedAt > 0 && (
                    <small className="last-saved">Last saved {stamp(savedAt)}</small>
                  )}
                </span>
              </button>
            ))}
          </nav>
        </Frame>
      </div>
      <div className="front-tools">
        <button
          className="tool a-well"
          aria-label={soundOn && volume ? 'Mute sound' : 'Enable sound'}
          title={soundOn && volume ? 'Mute sound' : 'Enable sound'}
          onClick={toggle}
        >
          {soundOn && volume ? <Volume2 /> : <VolumeX />}
        </button>
        <button
          type="button"
          className="tool a-well"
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
        <span>
          <Key>
            <ArrowLeft />
          </Key>
          <Key>
            <ArrowRight />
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
