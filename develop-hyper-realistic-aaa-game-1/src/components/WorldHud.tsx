import { useRef, type PointerEvent } from 'react'
import {
  ArrowUp,
  Backpack,
  Compass,
  Crosshair,
  Diamond,
  Heart,
  Map,
  Mouse,
  Pause,
  Shell,
  Sun,
  Swords,
  Waves,
} from 'lucide-react'
import { items, quests } from '../content'
import type { Game } from '../game/game'
import { towns, type Hud, type Journey, type Settings } from '../game/world'

export function WorldHud({
  hud,
  engine,
  journey,
  settings,
  onPause,
  onMap,
  onInventory,
}: {
  hud: Hud
  engine: Game
  journey: Journey
  settings: Settings
  onPause: () => void
  onMap: () => void
  onInventory: () => void
}) {
  const stick = useRef<HTMLSpanElement>(null)
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / (r.width * 0.34)))
    const y = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / (r.height * 0.34)))
    engine.input.stickX = x
    engine.input.stickY = -y
    if (stick.current) stick.current.style.transform = `translate(${x * 19}px, ${y * 19}px)`
  }
  const release = () => {
    engine.input.stickX = engine.input.stickY = 0
    if (stick.current) stick.current.style.transform = ''
  }
  const active = quests.find((q) => q.id === journey.tracked)
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  const heading = (Math.round(hud.yaw / (Math.PI / 4)) + 16) % 8
  return (
    <div className="world-hud">
      <div className={`damage-vignette ${hud.danger > 0.4 ? 'visible' : ''}`} />
      <div className="world-topleft">
        <div className="eyebrow">
          <Compass size={13} />
          {hud.ocean ? 'Open waters' : 'Current region'}
        </div>
        <h2>{hud.ocean ? 'The Caribbean Sea' : towns[hud.site].title}</h2>
        {active && !journey.claimed.includes(active.id) && (
          <div className="hud-quest">
            <Diamond size={12} />
            <span>{active.name}</span>
          </div>
        )}
      </div>
      <div className="bearing-bar">
        <div className="compass-letters">
          <span>{directions[(heading + 6) % 8]}</span>
          <i />
          <span>{directions[heading]}</span>
          <i />
          <span>{directions[(heading + 2) % 8]}</span>
        </div>
        <span
          className="bearing-pointer"
          style={{ left: `${50 + Math.max(-45, Math.min(45, hud.angle * 28))}%` }}
        />
        <small>
          {hud.target} <b>{hud.range} m</b>
        </small>
      </div>
      <div className="world-topright">
        <button className="hud-square" onClick={onMap} aria-label="Open world map">
          <Map size={17} />
        </button>
        <button className="hud-square" onClick={onPause} aria-label="Pause game">
          <Pause size={17} />
        </button>
        {settings.monitor && <span className="fps-readout">{hud.fps || '...'} FPS</span>}
      </div>
      {hud.threats.map((m, i) => (
        <span
          key={i}
          className={`threat-marker ${m.warn ? 'warn' : ''}`}
          style={{ left: `${m.x}%`, top: `${m.y}%` }}
        >
          <i style={{ width: `${m.hp * 100}%` }} />
        </span>
      ))}
      <div className={`aim-reticle ${hud.inRange ? 'target' : ''}`} />
      {hud.cue && (
        <div className={`hud-cue ${hud.cue.type}`} key={hud.cue.name}>
          <small>{hud.cue.type === 'talk' ? 'Conversation' : 'Island chronicle'}</small>
          <strong>{hud.cue.name}</strong>
          <p>{hud.cue.text}</p>
        </div>
      )}
      {hud.prompt && (
        <button className="interact-prompt" onClick={() => engine.input.press('interact')}>
          <kbd>E</kbd>
          {hud.prompt}
        </button>
      )}
      <div className="vitality-hud">
        <div>
          <Heart size={13} />
          <span>Vitality</span>
          <b>
            {Math.ceil(hud.health)} <i>/ {hud.max}</i>
          </b>
        </div>
        <div className="health-bar">
          <i style={{ width: `${(hud.health / hud.max) * 100}%` }} />
        </div>
        <span className="movement-state">
          <Waves size={12} />
          {hud.boat ? `Aboard ${hud.boat}` : hud.swim ? 'Swimming' : 'Amana · Island guardian'}
        </span>
      </div>
      {settings.hints && (
        <div className="world-hints">
          <span>
            <kbd>WASD</kbd>Move
          </span>
          <span>
            <Mouse size={13} />
            Drag to look
          </span>
          <span>
            <kbd>E</kbd>Interact
          </span>
        </div>
      )}
      <div className="action-hud">
        <button onClick={() => engine.input.press('cast')} aria-label={`Use ${items[journey.gear].name}`}>
          <span className="action-icon">
            {journey.gear === 'charm' ? <Shell /> : journey.gear === 'bow' ? <Crosshair /> : <Swords />}
          </span>
          <span>
            <kbd>F</kbd>
            {items[journey.gear].name}
          </span>
        </button>
        <button
          disabled={hud.ready < 0.99}
          onClick={() => engine.input.press('sun')}
          aria-label="Use Sunburst"
        >
          <span className="action-icon">
            <Sun />
          </span>
          <span>
            <kbd>Q</kbd>
            {hud.ready < 0.99 ? `${Math.ceil((1 - hud.ready) * 9)}s` : 'Sunburst'}
          </span>
        </button>
        <button onClick={onInventory} className="hud-inventory" aria-label="Open inventory">
          <Backpack size={19} />
        </button>
      </div>
      <div
        className="touch-stick"
        aria-label="Movement joystick"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag(e)
        }}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <span ref={stick} />
      </div>
      <button className="touch-jump" aria-label="Jump" onClick={() => engine.input.press('jump')}>
        <ArrowUp size={18} />
      </button>
    </div>
  )
}
