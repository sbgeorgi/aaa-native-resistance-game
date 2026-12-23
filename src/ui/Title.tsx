import { useEffect, useRef, useState } from 'react'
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
import { CompassRose, Key } from './Ornaments'
import { islands } from '@/game/world'
import { BUILD_NAME, VERSION } from '@/game/version'
import { devChrome } from '@/game/ui-rules'
import { sound } from '@/game/sound'
import type { Panel } from '@/game/simulation'

export type MenuCommand = Panel | 'continue' | 'new'
// The key art is painted by skin-title.css (so only a mounted one is fetched); the rest are the island paintings.
const vistas = [
  { art: 'dawn', name: 'First light', epithet: 'Home waters', image: '' },
  { art: 'storm', name: 'The storm watch', epithet: 'Fire on the water', image: '' },
  { art: 'staff', name: 'Stormlight', epithet: 'The conch staff', image: '' },
  { art: 'macana', name: 'The fleet', epithet: 'Obsidian edge', image: '' },
  ...[0, 3, 5, 6].map((id) => ({ art: '', name: islands[id].name, epithet: islands[id].epithet, image: islands[id].image })),
]
export function Emblem() {
  return (
    <div className="emblem" aria-label="Tideborn: Sovereign Isles">
      <span className="crest" aria-hidden="true" />
      <h1 aria-hidden="true">Tideborn</h1>
      <div className="subbrand">
        <span>Sovereign Isles</span>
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
    [vista, setVista] = useState(-1), // none until mounted: the server cannot know the player's hour
    [seen, setSeen] = useState<number[]>([])
  const front = useRef<HTMLDivElement>(null)
  const [mx, setMx] = useState(0),
    [my, setMy] = useState(0)
  const entries: { command: MenuCommand; label: string; icon: typeof ShipWheel | typeof CompassRose }[] = [
    ...(hasJourney ? [{ command: 'continue' as const, label: 'Continue', icon: ShipWheel }] : []),
    { command: 'new', label: 'New Journey', icon: CompassRose },
    { command: 'codex', label: 'Codex', icon: BookOpen },
    { command: 'settings', label: 'Settings', icon: Cog },
  ]
  const set = (n: number) => {
    if (n !== selection) sound.play('hover')
    setSelection(n)
  }
  const show = (n: number) => {
    setVista(n)
    setSeen((s) => (s.includes(n) ? s : [...s, n]))
  }
  const flip = (dir: number) => {
    show((Math.max(0, vista) + dir + vistas.length) % vistas.length)
    sound.play('select')
  }
  // by day the bay at first light, by night the storm
  useEffect(() => {
    const hour = new Date().getHours()
    show(hour >= 6 && hour < 18 ? 0 : 1)
  }, [])
  // the neighbours load once the first backdrop is up, so a flip crossfades onto a painted picture
  useEffect(() => {
    if (vista < 0) return
    const t = setTimeout(() => {
      const near = [vista + 1, vista + vistas.length - 1].map((n) => n % vistas.length)
      setSeen((s) => [...s, ...near.filter((n) => !s.includes(n))])
    }, 3500)
    return () => clearTimeout(t)
  }, [vista])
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
  const scene = vistas[Math.max(0, vista)]
  return (
    <section
      className={'front' + (hasJourney ? ' returning' : '') + (scene.art ? ' art' : '')}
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
        {vistas.map(
          (v, k) =>
            (k === vista || seen.includes(k)) && (
              <div
                key={k}
                className={'vista ' + (v.art ? 'vista-art vista-' + v.art : 'vista-' + (k - 4)) + (k === vista ? ' visible-vista' : '')}
                style={v.art ? undefined : { backgroundImage: `url(${v.image})` }}
              >
                {v.art && (
                  <div className="art-stage">
                    <i className="art-glow" />
                    <i className="art-glow art-glow-far" />
                  </div>
                )}
              </div>
            ),
        )}
      </div>
      {scene.art && scene.art !== 'dawn' && <div className="front-rain" aria-hidden="true" />}
      <div className="front-light" />
      <div className="front-veil" />
      <Fireflies />
      <div className="title-column">
        <Emblem />
        <nav className="choices" aria-label="Main menu">
          {entries.map(({ command, label, icon: Icon }, idx) => (
            <button
              key={command}
              type="button"
              onMouseEnter={() => set(idx)}
              onFocus={() => set(idx)}
              onClick={() => action(command)}
              className={'choice' + (idx === selection ? ' chosen' : '')}
            >
              <span className="brush" />
              <span className="choice-icon">
                <Icon />
              </span>
              <span className="choice-label">
                {label}
                {command === 'continue' && savedAt > 0 && (
                  <small className="last-saved">
                    Last saved {stamp(savedAt)}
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
                key={v.name}
                aria-label={'Show ' + v.name}
                aria-pressed={i === vista}
                onClick={() => {
                  show(i)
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
