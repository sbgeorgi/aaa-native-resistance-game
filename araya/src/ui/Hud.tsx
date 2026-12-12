import { useRef, type PointerEvent } from 'react'
import {
  ArrowUpFromLine,
  Map as MapIcon,
  MessageCircle,
  Mouse,
  Pause,
  Sailboat,
  ScanEye,
  Waves,
} from 'lucide-react'
import type { Input } from '../game/input'
import type { Hud, Marker } from '../game/state'
import { clamp, delta } from '../game/geography'
import { Sun, Glyph } from './Emblems'

function Compass({ hud: h }: { hud: Hud }) {
  const course = h.compassTarget === null ? null : clamp(delta(h.compassTarget - h.yaw) * 54, -46, 46)
  const turn = (h.yaw * 180) / Math.PI
  const marks = []
  for (let a = Math.floor(turn / 15) - 4; a <= Math.floor(turn / 15) + 4; a++) {
    const dir = (a + 48) % 24
    marks.push(
      <span key={a} className={dir % 6 ? '' : 'north'} style={{ left: `${50 + (a * 15 - turn) * 0.94}%` }}>
        {dir % 3 === 0 ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][dir / 3] : ''}
      </span>,
    )
  }
  return (
    <div className="compass">
      <div>{marks}</div>
      {course !== null && <b style={{ left: `${course + 50}%` }} />}
    </div>
  )
}

function Flag({ m }: { m: Marker }) {
  return (
    <div
      className={`marker ${m.kind} ${m.target ? 'target' : ''}`}
      style={{ left: `${m.x}%`, top: `${m.y}%` }}
    >
      {m.kind === 'foe' ? (
        <i />
      ) : m.kind === 'sun' ? (
        <Sun />
      ) : m.kind === 'vessel' ? (
        <Sailboat />
      ) : m.kind === 'friend' ? (
        <MessageCircle />
      ) : (
        <Glyph />
      )}
      {m.text && <span>{m.text}</span>}
      {m.health !== undefined && m.health < 1 && (
        <b>
          <span style={{ width: `${m.health * 100}%` }} />
        </b>
      )}
    </div>
  )
}

function Touch({ input }: { input: Input }) {
  const nub = useRef<HTMLDivElement>(null)
  function joystick(e: PointerEvent<HTMLDivElement>) {
    e.preventDefault()
    const el = e.currentTarget
    if (e.type === 'pointerdown') el.setPointerCapture(e.pointerId)
    if (!el.hasPointerCapture(e.pointerId)) return
    const r = el.getBoundingClientRect(),
      x = (e.clientX - r.left) / r.width - 0.5,
      y = (e.clientY - r.top) / r.height - 0.5
    const l = Math.max(0.348, Math.hypot(x, y))
    input.stickX = x / l
    input.stickY = y / l
    if (nub.current) nub.current.style.transform = `translate(${input.stickX * 85}%,${input.stickY * 85}%)`
  }
  function stop() {
    input.stickX = input.stickY = 0
    if (nub.current) nub.current.style.transform = ''
  }
  return (
    <div className="touch-controls">
      <div
        className="stick"
        onPointerDown={joystick}
        onPointerMove={joystick}
        onLostPointerCapture={stop}
        onPointerUp={stop}
        onPointerCancel={stop}
      >
        <div ref={nub} />
      </div>
      <button
        className="tide-btn"
        aria-label="Tidecall"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          input.press('cast')
          input.hold = true
        }}
        onLostPointerCapture={() => (input.hold = false)}
        onPointerUp={() => (input.hold = false)}
      >
        <Waves />
      </button>
      <button className="jump-btn" aria-label="Jump" onClick={() => input.press('jump')}>
        <ArrowUpFromLine />
      </button>
      <button className="burst-btn" aria-label="Surge" onClick={() => input.press('surge')}>
        <Sun />
      </button>
      <button className="view-btn" aria-label="Change camera" onClick={() => input.press('camera')}>
        <ScanEye />
      </button>
    </div>
  )
}

type HudProps = { hud: Hud; input: Input; hints: boolean; pause: () => void; map: () => void }
export function Overlay({ hud: h, input, hints, pause, map }: HudProps) {
  const sailing = h.aboard !== null,
    ready = h.energy >= 100
  return (
    <div className="hud">
      <div className="damage" style={{ opacity: h.hit * 0.732 }} />
      <div className="task">
        <Glyph />
        <div>
          <h3>{h.objective}</h3>
          <span>{h.detail}</span>
        </div>
      </div>
      <Compass hud={h} />
      <div className="hud-nav flex items-center">
        <button onClick={map} aria-label="World map">
          <MapIcon />
          <kbd>M</kbd>
        </button>
        <button onClick={pause} aria-label="Pause">
          <Pause />
          <kbd>Esc</kbd>
        </button>
      </div>
      {!sailing && <div className={`reticle ${h.focus ? 'locked' : ''}`} />}
      {h.markers.map((m) => (
        <Flag key={m.id} m={m} />
      ))}
      <div className={`vitals flex items-center ${ready ? 'primed' : ''}`}>
        <div className="energy-seal">
          <Sun />
        </div>
        <div className="meters">
          <div>
            <span style={{ width: `${(100 * h.life) / h.max}%` }} />
          </div>
          <div>
            <span style={{ width: `${h.energy}%` }} />
          </div>
          <span className="surge">
            <kbd>Q</kbd> Surge{ready ? ' ready' : ''}
          </span>
        </div>
      </div>
      <div className="context">
        {h.prompt && (
          <button type="button" className="use" onClick={() => input.press('use')}>
            <kbd>E</kbd>
            {h.prompt}
          </button>
        )}
        {h.note && (
          <div key={h.note.title} className={`notice ${h.note.type}`} role="status">
            <h3>{h.note.title}</h3>
            {h.note.detail && <p>{h.note.detail}</p>}
          </div>
        )}
      </div>
      {hints && (
        <div className="game-help key-guide">
          {sailing ? (
            <>
              <span>
                <kbd>W</kbd>
                <kbd>S</kbd>Sail
              </span>
              <span>
                <kbd>A</kbd>
                <kbd>D</kbd>Steer
              </span>
            </>
          ) : (
            <>
              {h.elapsed < 34 && (
                <span>
                  <kbd>WASD</kbd>
                  {h.swimming ? 'Swim' : 'Move'}
                </span>
              )}
              <span>
                <kbd>
                  <Mouse />
                </kbd>{' '}
                / <kbd>F</kbd>Tidecall
              </span>
            </>
          )}
          <span>
            <kbd>V</kbd>View
          </span>
          {h.elapsed < 34 && !sailing && (
            <span>
              <kbd>Shift</kbd>Sprint
            </span>
          )}
        </div>
      )}
      <Touch input={input} />
    </div>
  )
}
