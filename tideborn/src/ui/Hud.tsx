import { useRef, type CSSProperties, type PointerEvent } from 'react'
import {
  ArrowBigUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  Map as MapIcon,
  Pause,
  Waves,
} from 'lucide-react'
import type { Game } from '../game/game'
import { clamp, towns, type Hud, type Settings } from '../game/world'
import { IconButton, type Navigate } from './Menus'
import { Rose, Sun } from './Ornaments'

function Compass({ hud }: { hud: Hud }) {
  const step = Math.PI / 8
  const center = Math.round(hud.yaw / step)
  const pos = (hud.angle * 100) / 2.45
  return (
    <div className="compass">
      <div className="bearing-scale">
        {Array.from({ length: 11 }, (_, i) => {
          const notch = center + i - 5
          const x = ((notch * step - hud.yaw) * 100) / 2.45
          const caption = ['N', '', 'NE', '', 'E', '', 'SE', '', 'S', '', 'SW', '', 'W', '', 'NW', ''][
            ((notch % 16) + 16) % 16
          ]
          return (
            <span key={notch} style={{ left: `${50 + x}%` }}>
              {caption || <i />}
            </span>
          )
        })}
      </div>
      <i className="compass-center" />
      <div className="gold-marker" style={{ left: `${clamp(pos + 50, 0, 100)}%` }}>
        {pos < -50 ? <ChevronLeft /> : pos > 50 ? <ChevronRight /> : <span />}
      </div>
      <div className="target-label">
        {hud.target} <b> {hud.range} m</b>
      </div>
    </div>
  )
}

function Touch({ game, hud }: { game: Game; hud: Hud }) {
  const pad = useRef<HTMLDivElement>(null)
  const stick = useRef<HTMLSpanElement>(null)
  const move = (e: PointerEvent) => {
    if (!pad.current?.hasPointerCapture(e.pointerId)) return
    const rect = pad.current.getBoundingClientRect()
    const x = e.clientX - rect.x - rect.width / 2,
      y = e.clientY - rect.y - rect.height / 2
    const length = Math.max(Math.hypot(x, y), rect.width * 0.34)
    game.input.stickX = x / length
    game.input.stickY = -y / length
    if (stick.current)
      stick.current.style.transform = `translate(${(x / length) * rect.width * 0.31}px,${(y / length) * rect.width * 0.31}px)`
  }
  const stop = () => {
    game.input.stickX = 0
    game.input.stickY = 0
    if (stick.current) stick.current.style.transform = ''
  }
  return (
    <div className="touch">
      <div
        className="stick"
        ref={pad}
        role="application"
        aria-label="Move and steer"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={move}
        onLostPointerCapture={stop}
      >
        <span ref={stick} />
      </div>
      <button
        aria-label="Tide pulse"
        className="touch-pulse"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          game.input.cast(true)
        }}
        onLostPointerCapture={() => game.input.cast(false)}
      >
        <Waves />
      </button>
      <button
        aria-label="Sunburst"
        className="touch-sun"
        disabled={hud.ready < 0.999}
        onPointerDown={() => game.input.press('sun')}
      >
        <Sun />
      </button>
      {!hud.boat && !hud.swim && (
        <button aria-label="Jump" className="touch-jump" onPointerDown={() => game.input.press('jump')}>
          <ArrowBigUp />
        </button>
      )}
    </div>
  )
}

export default function GameHud({
  hud,
  game,
  settings,
  navigate,
}: {
  hud: Hud
  game: Game
  settings: Settings
  navigate: Navigate
}) {
  const here = towns[hud.site]
  const cleared = hud.remaining === 0
  const atSea = hud.ocean || !!hud.boat
  const name = atSea
    ? hud.boat === 'caravel'
      ? 'The Caravel'
      : hud.boat === 'launch'
        ? 'Landing Boat'
        : hud.boat
          ? 'Outrigger Canoe'
          : 'Open Sea'
    : here.name
  return (
    <div className="hud">
      <div className="hud-light" />
      <div className="hurt" style={{ opacity: hud.danger }} />
      <section className="quest">
        <Rose />
        <div>
          <h2>{name}</h2>
          <p>
            {atSea ? `${hud.secured} of 3 villages free` : cleared ? 'Village defended' : `Repel the invasion`}
          </p>
          {!atSea && !cleared && (
            <div className="wave-info">
              Wave {hud.wave} / 2 <i /> {hud.remaining} remaining
            </div>
          )}
        </div>
      </section>
      <Compass hud={hud} />
      <nav className="hud-buttons interact">
        <IconButton title="World map (M)" action={() => navigate('map')}>
          <MapIcon />
        </IconButton>
        <IconButton title="Pause (Esc)" action={() => navigate('pause')}>
          <Pause />
        </IconButton>
      </nav>
      {hud.threats.map((marker, i) => (
        <div
          key={i}
          className={`enemy ${marker.warn ? 'warning' : ''}`}
          style={{ left: `${marker.x}%`, top: `${marker.y}%` }}
        >
          <ChevronDown />
          {marker.hp < 1 && (
            <div>
              <i style={{ width: `${marker.hp * 100}%` }} />
            </div>
          )}
        </div>
      ))}
      <i className={`reticle ${hud.inRange ? 'ready' : ''}`} />
      <div className="vitals">
        <div className="ability" style={{ '--ready': `${hud.ready * 100}%` } as CSSProperties}>
          <Sun />
        </div>
        <div className="gauge">
          <div className="hp-value">
            <Heart />
            {Math.ceil(hud.health)} <span>/ {hud.max}</span>
          </div>
          <div className="healthbar">
            <div style={{ width: `${(100 * hud.health) / hud.max}%` }} />
          </div>
          <div className="sun-info">
            <kbd>Q</kbd>Sunburst {hud.ready < 1 ? Math.ceil((1 - hud.ready) * 9) + 's' : ''}
          </div>
        </div>
      </div>
      {hud.cue && (
        <div className={`cue ${hud.cue.type}`} key={hud.cue.name} role="status">
          <h3>{hud.cue.name}</h3>
          <p>{hud.cue.text}</p>
        </div>
      )}
      {hud.prompt && (
        <button className="interact prompt" onClick={() => game.input.press('interact')}>
          <kbd>E</kbd>
          {hud.prompt}
        </button>
      )}
      {settings.hints && (
        <div className="hud-hints">
          {hud.boat ? (
            <>
              <span>
                <kbd>W S</kbd>Sail
              </span>
              <span>
                <kbd>A D</kbd>Steer
              </span>
              <span>
                <kbd>Shift</kbd>Full sail
              </span>
            </>
          ) : (
            <>
              <span>
                <kbd>WASD</kbd>
                {hud.swim ? 'Swim' : 'Move'}
              </span>
              <span>
                <kbd>Drag</kbd>Look
              </span>
              <span>
                <kbd>F</kbd>Tide pulse
              </span>
              {!hud.prompt && (
                <span>
                  <kbd>E</kbd>Interact
                </span>
              )}
            </>
          )}
        </div>
      )}
      <Touch game={game} hud={hud} />
    </div>
  )
}
