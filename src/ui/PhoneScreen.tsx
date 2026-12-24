import { useEffect, useId, useRef } from 'react'
import { Smartphone } from 'lucide-react'
import { seen, type ScreenMode } from '@/game/phone-screen'
import { useModalFocus } from './useModalFocus'
import './phone-screen.css'

const modes = [['turned', 'Turned'], ['upright', 'Upright']] as const

// A phone held upright; the turned one is the same drawing laid on its side. Sun over swell, thumb stick, two buttons
function Phone({ turned = false }: { turned?: boolean }) {
  return (
    <svg className="phone-art" viewBox="0 0 120 120" aria-hidden="true">
      {turned ? (
        <>
          <rect x="6" y="31" width="108" height="58" rx="10" />
          <rect className="glass" x="17" y="36" width="86" height="48" rx="3" />
          <circle className="sun" cx="60" cy="51" r="7" />
          <path d="M20 66q10-6 20 0t20 0t20 0t20 0" />
          <circle cx="29" cy="74" r="6" />
          <circle cx="86" cy="77" r="3.5" />
          <circle cx="95" cy="70" r="3.5" />
        </>
      ) : (
        <>
          <rect x="31" y="6" width="58" height="108" rx="10" />
          <rect className="glass" x="36" y="17" width="48" height="86" rx="3" />
          <circle className="sun" cx="60" cy="42" r="7" />
          <path d="M38 61q5.500-6 11 0t11 0t11 0t11 0" />
          <circle cx="47" cy="90" r="6" />
          <circle cx="68" cy="94" r="3.5" />
          <circle cx="76" cy="86" r="3.5" />
        </>
      )}
    </svg>
  )
}

/** First start on a phone: the one question, before play begins */
export function ScreenChoice({ pick }: { pick: (mode: ScreenMode) => void }) {
  const box = useRef<HTMLDivElement>(null), title = useId(), shown = useRef(Infinity)
  useModalFocus(box)
  useEffect(() => {
    shown.current = performance.now()
  }, [])
  return (
    <div ref={box} tabIndex={-1} className="phone-screen" role="dialog" aria-modal="true" aria-labelledby={title}>
      <h2 id={title}>How will you hold your phone?</h2>
      <div className="phone-choice">
        {modes.map(([mode, name]) => (
          <button key={mode} type="button" className={mode} onClick={() => seen(shown.current, performance.now()) && pick(mode)}>
            <Phone turned={mode === 'turned'} />
            <b>{name}</b>
            {mode === 'turned' && <small>Recommended</small>}
          </button>
        ))}
      </div>
      <p>You can change this any time in Settings.</p>
    </div>
  )
}

/** Turned is chosen and the phone is upright. It lies over whatever is open and touches none of it */
export function TurnCue({ still, turn, upright }: { still: boolean; turn?: () => void; upright: () => void }) {
  const box = useRef<HTMLDivElement>(null), title = useId()
  // the HUD or menu underneath is out of reach of Tab and screen readers. Before useModalFocus, so that focus can go back
  useEffect(() => {
    const under = [...(box.current?.parentElement?.children ?? [])].filter((e): e is HTMLElement => e instanceof HTMLElement && e !== box.current && !e.inert)
    for (const e of under) e.inert = true
    return () => {
      for (const e of under) e.inert = false
    }
  }, [])
  useModalFocus(box)
  return (
    <div ref={box} tabIndex={-1} className="phone-screen" role="alertdialog" aria-modal="true" aria-labelledby={title}>
      <div className={'phone-turn' + (still ? ' still' : '')}>
        <Phone />
      </div>
      <h2 id={title}>Turn your phone</h2>
      <p>The game is paused. Nothing happens? Turn off your phone’s rotation lock.</p>
      {turn && (
        <button type="button" className="primary" onClick={turn}>
          Turn it for me
        </button>
      )}
      <button type="button" className="secondary" onClick={upright}>
        Play upright instead
      </button>
      <p>You can change this any time in Settings.</p>
    </div>
  )
}

/** The pause menu's small switch, beside Close: the menu's own list already scrolls on a turned phone */
export function ScreenSwitch({ value = 'turned', pick }: { value?: ScreenMode; pick: (mode: ScreenMode) => void }) {
  return (
    <button type="button" className="screen-switch" onClick={() => pick(value === 'turned' ? 'upright' : 'turned')}>
      <Smartphone size={16} aria-hidden="true" />
      Screen: {value === 'turned' ? 'Turned' : 'Upright'}
    </button>
  )
}

/** The Settings row */
export function ScreenRow({ value = 'turned', pick }: { value?: ScreenMode; pick: (mode: ScreenMode) => void }) {
  return (
    <div className="setting screen-row">
      <span>Phone screen</span>
      <div className="segments" role="group" aria-label="Phone screen">
        {modes.map(([mode, name]) => (
          <button key={mode} type="button" className={value === mode ? 'active' : ''} aria-pressed={value === mode} onClick={() => pick(mode)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}
