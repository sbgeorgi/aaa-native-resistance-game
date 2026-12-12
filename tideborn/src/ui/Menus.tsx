import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  DoorOpen,
  Gamepad2,
  Map as MapIcon,
  Maximize,
  Minimize,
  Play,
  RotateCcw,
  Settings as Cog,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react'
import { defaults, type Quality, type Settings } from '../game/world'
import { sound } from '../game/sound'
import { Frieze, Rose, Sun, Wordmark } from './Ornaments'

export type Screen =
  | 'title'
  | 'play'
  | 'loading'
  | 'pause'
  | 'map'
  | 'settings'
  | 'controls'
  | 'restart'
  | 'lost'
  | 'victory'
  | 'error'
export type Navigate = (screen: Screen) => void

export function IconButton({
  title,
  children,
  action,
  className = '',
}: {
  title: string
  children: ReactNode
  action: () => void
  className?: string
}) {
  return (
    <button
      className={`round-control ${className}`}
      type="button"
      aria-label={title}
      title={title}
      onClick={action}
    >
      {children}
    </button>
  )
}

export function Utilities({ settings, change }: { settings: Settings; change: (s: Settings) => void }) {
  const [full, setFull] = useState(!!document.fullscreenElement)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    const check = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', check)
    return () => document.removeEventListener('fullscreenchange', check)
  }, [])
  useEffect(() => {
    if (!unavailable) return
    const timer = setTimeout(() => setUnavailable(false), 3400)
    return () => clearTimeout(timer)
  }, [unavailable])
  const toggle = async () => {
    sound.play('select')
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setUnavailable(true)
    }
  }
  const audible = settings.sound && settings.volume > 0
  return (
    <div className="utilities">
      <IconButton
        title={audible ? 'Mute sound' : 'Enable sound'}
        action={() => {
          change({ ...settings, sound: !audible, volume: settings.volume || defaults.volume })
          if (!audible) {
            sound.unlock()
            sound.play('bell')
          }
        }}
      >
        {audible ? <Volume2 /> : <VolumeX />}
      </IconButton>
      <IconButton title={full ? 'Exit fullscreen' : 'Fullscreen'} action={toggle}>
        {full ? <Minimize /> : <Maximize />}
      </IconButton>
      {unavailable && (
        <span role="status" className="absolute right-0 bottom-full mb-2 w-64 text-right text-sm text-shadow-lg">
          Fullscreen is unavailable in this window.
        </span>
      )}
    </div>
  )
}

type Item = { label: string; icon: ReactNode; action: () => void }
function Actions({ items }: { items: Item[] }) {
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLElement>(null)
  useEffect(() => {
    const move = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const dir = ['ArrowDown', 'KeyS'].includes(e.code) ? 1 : ['ArrowUp', 'KeyW'].includes(e.code) ? -1 : 0
      if (dir) {
        e.preventDefault()
        const next = (index + dir + items.length) % items.length
        setIndex(next)
        list.current?.querySelectorAll('button')[next].focus({ preventScroll: true })
        sound.play('hover')
      } else if (e.code === 'Space' || e.code === 'Enter') {
        if (e.target instanceof HTMLButtonElement && !list.current?.contains(e.target)) return
        e.preventDefault()
        if (!e.repeat) items[index].action()
      }
    }
    window.addEventListener('keydown', move)
    return () => window.removeEventListener('keydown', move)
  }, [index, items])
  return (
    <nav ref={list} aria-label="Game menu" className="menu-actions">
      {items.map(({ label, icon, action }, i) => (
        <button
          type="button"
          key={label}
          className={i === index ? 'menu-action chosen' : 'menu-action'}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse' && i !== index) {
              setIndex(i)
              sound.play('hover')
            }
          }}
          onFocus={() => setIndex(i)}
          onClick={action}
        >
          <span className="menu-glyph">{icon}</span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}

export function MainMenu({
  paused,
  hasSave,
  navigate,
  start,
}: {
  paused: boolean
  hasSave: boolean
  navigate: Navigate
  start: (resume: boolean) => void
}) {
  const items: Item[] = []
  if (paused) items.push({ label: 'Resume', icon: <Play />, action: () => navigate('play') })
  else {
    if (hasSave) items.push({ label: 'Continue', icon: <Play />, action: () => start(true) })
    items.push({ label: 'New Game', icon: <Rose />, action: () => (hasSave ? navigate('restart') : start(false)) })
  }
  items.push(
    { label: 'World Map', icon: <MapIcon />, action: () => navigate('map') },
    { label: 'Controls', icon: <Gamepad2 />, action: () => navigate('controls') },
    { label: 'Settings', icon: <Cog />, action: () => navigate('settings') },
  )
  if (paused) items.push({ label: 'Main Menu', icon: <DoorOpen />, action: () => navigate('title') })
  return (
    <div className={`menu-screen ${paused ? 'paused' : ''}`}>
      <main className={`menu-stack ${items.length > 4 ? 'extended' : ''}`}>
        {paused ? (
          <header className="pause-heading">
            <Sun />
            <span>Journey Paused</span>
            <h1>Tideborn</h1>
          </header>
        ) : (
          <Wordmark />
        )}
        <Actions items={items} />
      </main>
      <div className="nav-instructions" aria-hidden="true">
        <span>
          <kbd>
            <ArrowUp />
          </kbd>
          <kbd>
            <ArrowDown />
          </kbd>
          Navigate
        </span>
        <span>
          <kbd className="enter">
            <CornerDownLeft />
          </kbd>
          Select
        </span>
      </div>
    </div>
  )
}

export function Back({ action }: { action: () => void }) {
  return (
    <button className="back" type="button" onClick={action}>
      <ArrowLeft /> Back <kbd>Esc</kbd>
    </button>
  )
}

export function Panel({ title, children, back }: { title: string; children: ReactNode; back: () => void }) {
  return (
    <section className="panel" aria-label={title}>
      <Back action={back} />
      <main className="panel-inner">
        <div className="panel-heading">
          <Sun />
          <h2>{title}</h2>
          <Frieze />
        </div>
        {children}
      </main>
    </section>
  )
}

const onFoot = [
  ['Move', 'W', 'A', 'S', 'D'],
  ['Look around', 'Drag', 'or', 'Arrows'],
  ['Sprint / Jump', 'Shift', '/', 'Space'],
  ['Tide pulse', 'Click', 'or', 'F'],
  ['Sunburst', 'Q'],
  ['Talk, gather or board', 'E'],
  ['Change view', 'V'],
  ['World map / Pause', 'M', '/', 'Esc'],
]
const aboard = [
  ['Board a nearby vessel', 'E'],
  ['Forward / Reverse', 'W', '/', 'S'],
  ['Steer', 'A', 'D'],
  ['Full sail', 'Shift'],
  ['Look around', 'Drag', 'or', 'Arrows'],
  ['Tide pulse / Sunburst', 'F', '/', 'Q'],
  ['Disembark', 'E'],
  ['World map / Pause', 'M', '/', 'Esc'],
]
const touch = [
  ['Move or steer', 'Left stick'],
  ['Look around', 'Drag'],
  ['Sprint or full sail', 'Push stick fully'],
  ['Tide pulse', 'Hold wave'],
  ['Sunburst', 'Sun'],
  ['Jump', 'Arrow'],
  ['Interact, board or land', 'Tap prompt'],
  ['World map / Pause', 'Top right'],
]
export function ControlPanel({ back }: { back: () => void }) {
  const [section, select] = useState(matchMedia('(pointer:coarse)').matches ? 2 : 0)
  const rows = [onFoot, aboard, touch][section]
  return (
    <Panel title="Controls" back={back}>
      <div className="subnav">
        {['On foot', 'Sailing', 'Touch'].map((s, i) => (
          <button
            type="button"
            aria-pressed={section === i}
            key={s}
            onClick={() => {
              select(i)
              sound.play('select')
            }}
          >
            {s}
          </button>
        ))}
      </div>
      <dl className="key-list">
        {rows.map(([label, ...keys]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {keys.map((k) => (['/', 'or'].includes(k) ? <span key={k}>{k}</span> : <kbd key={k}>{k}</kbd>))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="hint-copy">
        {section === 1
          ? 'Swim close to any caravel to take command. Sail to a shoreline and disembark in the shallows.'
          : 'Face the landing party and hold Tide pulse to repel them. Sunburst strikes all nearby invaders and briefly protects you.'}
      </p>
    </Panel>
  )
}

export function SettingsPanel({
  settings: s,
  change,
  back,
}: {
  settings: Settings
  change: (s: Settings) => void
  back: () => void
}) {
  const levels: Quality[] = ['Auto', 'Performance', 'High']
  const step = (i: number) => {
    change({ ...s, quality: levels[(levels.indexOf(s.quality) + i + levels.length) % levels.length] })
    sound.play('hover')
  }
  function toggle(name: string, prop: 'invert' | 'hints' | 'sound') {
    return (
      <div className="preference">
        <span>{name}</span>
        <button
          role="switch"
          aria-checked={s[prop]}
          aria-label={name}
          className="switch"
          type="button"
          onClick={() => {
            change({ ...s, [prop]: !s[prop] })
            sound.unlock()
            sound.play('select')
          }}
        >
          {s[prop] ? 'On' : 'Off'}
          <i />
        </button>
      </div>
    )
  }
  const slider = (name: string, prop: 'volume' | 'sensitivity') => (
    <label className="preference">
      <span>{name}</span>
      <span className="slider">
        <input
          type="range"
          min={0}
          max={100}
          style={{ '--value': s[prop] + '%' } as CSSProperties}
          value={s[prop]}
          onChange={(e) => {
            change({ ...s, [prop]: Number(e.target.value), sound: prop === 'volume' ? true : s.sound })
            if (prop === 'volume') sound.unlock()
          }}
        />
        <output>{s[prop]}</output>
      </span>
    </label>
  )
  return (
    <Panel title="Settings" back={back}>
      <div className="setting-list">
        {toggle('Sound', 'sound')}
        {slider('Master volume', 'volume')}
        {slider('Look sensitivity', 'sensitivity')}
        {toggle('Invert vertical look', 'invert')}
        {toggle('Control hints', 'hints')}
        <div className="preference">
          <span>Graphics quality</span>
          <div className="quality">
            <button aria-label="Previous quality" onClick={() => step(-1)}>
              <ChevronLeft />
            </button>
            <span>{s.quality}</span>
            <button aria-label="Next quality" onClick={() => step(1)}>
              <ChevronRight />
            </button>
          </div>
        </div>
      </div>
      <button
        className="reset"
        onClick={() => {
          change({ ...defaults })
          sound.play('select')
        }}
      >
        <RotateCcw />
        Restore defaults
      </button>
    </Panel>
  )
}

export function Loading({ progress }: { progress: number }) {
  return (
    <div className="loading" role="status">
      <div className="load-story">
        <Sun />
        <div>Isles of Resistance</div>
        <h2>Tideborn</h2>
        <p>
          You are Amana, guardian of Yara. Conquistadors have come to enslave your people. Call on the tides and
          defend the three villages.
        </p>
      </div>
      <div className="load-track">
        <span>Crossing the sea</span>
        <div>
          <i style={{ width: `${Math.max(3, progress * 100)}%` }} />
        </div>
      </div>
    </div>
  )
}

export function Message({
  screen,
  navigate,
  newGame,
  retry,
}: {
  screen: 'lost' | 'restart' | 'error' | 'victory'
  navigate: Navigate
  newGame: () => void
  retry: () => void
}) {
  const [title, copy] = {
    restart: ['A new journey?', 'Beginning a new game will replace your saved journey.'],
    lost: ['The tide recedes', 'Your people carry you to safety. The villages you defended remain free.'],
    victory: [
      'The isles stand free',
      'The last landing party has retreated. Your people are free, and the sea and the old courts are yours to explore.',
    ],
    error: [
      'Unable to set sail',
      'The islands could not load. Check your connection and enable WebGL 2 in your browser, then try again.',
    ],
  }[screen]
  return (
    <section className="interlude" role="dialog" aria-labelledby="inter-title">
      <div className="inter-content">
        {screen === 'lost' ? <Waves /> : <Sun />}
        <h2 id="inter-title">{title}</h2>
        <p>{copy}</p>
        <div className="message-buttons">
          {screen === 'restart' && (
            <>
              <button onClick={newGame}>New Game</button>
              <button onClick={() => navigate('title')}>
                <X />
                Cancel
              </button>
            </>
          )}
          {screen === 'lost' && <button onClick={retry}>Return to shore</button>}
          {screen === 'victory' && <button onClick={() => navigate('play')}>Keep exploring</button>}
          {screen !== 'restart' && <button onClick={() => navigate('title')}>Main Menu</button>}
        </div>
      </div>
    </section>
  )
}
