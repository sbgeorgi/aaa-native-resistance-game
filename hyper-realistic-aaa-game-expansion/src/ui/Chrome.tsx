import {
  ArrowRight,
  Backpack,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Gamepad2,
  Keyboard,
  Map,
  MapPin,
  Maximize,
  Play,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useState } from 'react'
import { scenes } from '../content'

export type Page = 'play' | 'map' | 'journal' | 'inventory'
export function Emblem({ size = 43, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 52 52" fill="none" aria-hidden="true">
      <path d="M26 2 32 15 28 12 28 29 26 34 24 29 24 12 20 15Z" fill="currentColor" />
      <path
        d="m4 13 15 7 4 9-13-8 4 7 9 6 3 10 3-10 9-6 4-7-13 8 4-9 15-7-6 17-11 8-5 12-5-12-11-8Z"
        fill="currentColor"
      />
      <path
        d="m12 10 9 5-2 2-8-5Zm28 0-9 5 2 2 8-5ZM4 33l12 6 3 6-10-7Zm44 0-12 6-3 6 10-7Z"
        fill="currentColor"
      />
      <path d="m26 18 3 6-3 5-3-5Z" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

export function Ornament({ short = false }: { short?: boolean }) {
  return (
    <span className={`ornament ${short ? 'short' : ''}`} aria-hidden="true">
      <i />
      <b />
      <i />
    </span>
  )
}

export function Header({
  page,
  onPage,
  audio,
  onAudio,
  onSettings,
}: {
  page: Page
  onPage: (p: Page) => void
  audio: boolean
  onAudio: () => void
  onSettings: () => void
}) {
  const links = [
    { id: 'play', name: 'Play', Icon: Gamepad2 },
    { id: 'map', name: 'World map', Icon: Map },
    { id: 'journal', name: 'Journal', Icon: BookOpen },
    { id: 'inventory', name: 'Inventory', Icon: Backpack },
  ] as const
  return (
    <header className="topbar">
      <button className="brand" onClick={() => onPage('play')} aria-label="Tideborn home">
        <Emblem />
        <span>
          <strong>Tideborn</strong>
          <small>Isles of Resistance</small>
        </span>
      </button>
      <nav className="main-nav" aria-label="Campaign navigation">
        {links.map(({ id, name, Icon }) => (
          <button
            key={id}
            className={`nav-link ${page === id ? 'active' : ''}`}
            onClick={() => onPage(id)}
            aria-current={page === id ? 'page' : undefined}
          >
            <Icon size={16} strokeWidth={1.65} />
            <span>{name}</span>
          </button>
        ))}
      </nav>
      <div className="header-tools">
        <button
          className="icon-button"
          onClick={onAudio}
          aria-label={audio ? 'Mute ambient sound' : 'Enable ambient sound'}
          title={audio ? 'Sound on' : 'Sound off'}
        >
          {audio ? <Volume2 /> : <VolumeX />}
        </button>
        <i />
        <button className="icon-button" onClick={onSettings} aria-label="Settings" title="Settings">
          <Settings />
        </button>
      </div>
    </header>
  )
}

export function Footer({
  onControls,
  onFull,
  hasSave,
  running,
}: {
  onControls: () => void
  onFull: () => void
  hasSave: boolean
  running: boolean
}) {
  return (
    <footer className="statusbar">
      <div className="status-left">
        <span className="status-light" />
        {running ? 'World active' : 'System ready'}
        <span className="footer-divider" />
        <span className="save-status">
          {hasSave ? <Check size={12} /> : null}
          {hasSave ? 'Progress saved locally' : 'Single-player session'}
        </span>
      </div>
      <div className="status-right">
        <button onClick={onFull}>
          <Maximize size={13} />
          Fullscreen
        </button>
        <span className="footer-divider" />
        <button onClick={onControls}>
          <Keyboard size={15} />
          Controls
        </button>
        <span className="build">v2.0</span>
      </div>
    </footer>
  )
}

export function Home({
  onPlay,
  onGuide,
  resume,
}: {
  onPlay: () => void
  onGuide: () => void
  resume: boolean
}) {
  const [scene, setScene] = useState(0)
  const active = scenes[scene]
  return (
    <main className="home-screen" aria-label="Campaign home">
      <div className="scene-art" key={scene}>
        <img src={active.image} alt={active.alt} fetchPriority="high" />
      </div>
      <div className="scene-shade" />
      <div className="scene-grain" />
      <div className="hero-content">
        <div className="hero-eyebrow">
          <span className="small-diamond" />
          <span>The Caribbean</span>
          <i />
          1512
        </div>
        <h1>Tideborn</h1>
        <div className="hero-subtitle">Isles of Resistance</div>
        <Ornament />
        <p>
          Your islands. Your people. Your resistance.
          <br />
          <span>Forge your own path in a living Caribbean world.</span>
        </p>
        <div className="hero-actions">
          <button className="gold-button enter-world" onClick={onPlay}>
            <Play size={15} fill="currentColor" />
            {resume ? 'Continue journey' : 'Enter world'}
            <ArrowRight size={17} />
          </button>
          <button className="glass-button" onClick={onGuide}>
            <BookOpen size={17} />
            Field guide
          </button>
        </div>
        <div className="campaign-mode">
          <span className="mode-line" />
          Story campaign
          <span className="mode-dot" />
          Open world
        </div>
      </div>
      <div className="region-strip">
        <div className="region-info" key={active.name}>
          <div className="region-mark">
            <Compass size={30} strokeWidth={1.05} />
          </div>
          <div>
            <div className="eyebrow">Region spotlight</div>
            <h2>{active.name}</h2>
            <div className="region-sub">
              <MapPin size={12} />
              {active.island}
              <span>/</span>
              {active.area}
            </div>
          </div>
        </div>
        <div className="region-chooser">
          <div className="showcase-label">
            <span>World showcase</span>
            <span>
              <b>0{scene + 1}</b>
              <i>/</i>03
            </span>
          </div>
          <div className="scene-thumbs">
            {scenes.map((s, i) => (
              <button
                key={s.name}
                className={`scene-thumb ${i === scene ? 'selected' : ''}`}
                onClick={() => setScene(i)}
                aria-label={`Preview ${s.name}`}
                aria-pressed={i === scene}
              >
                <img src={s.image.replace('.jpg', '-thumb.webp')} alt="" />
                <span>0{i + 1}</span>
              </button>
            ))}
          </div>
          <div className="mobile-carousel">
            <button aria-label="Previous scene" onClick={() => setScene((scene + 2) % 3)}>
              <ChevronLeft />
            </button>
            <button aria-label="Next scene" onClick={() => setScene((scene + 1) % 3)}>
              <ChevronRight />
            </button>
          </div>
        </div>
      </div>
    </main>
  )
}
