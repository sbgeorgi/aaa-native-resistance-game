import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import { motion } from 'motion/react'
import { defaults, type Settings, type Save } from '../game/state'
import { nearestTown, towns } from '../game/geography'
import { sound } from '../game/sound'
import { Display, Hints, MenuList, type Choice } from './Title'
import { Filigree, Glyph, Sun } from './Emblems'

export function Back({ exit }: { exit: () => void }) {
  return (
    <button type="button" onClick={exit} className="back inline-flex items-center gap-3">
      <ArrowLeft size={19} />
      Back <kbd>Esc</kbd>
    </button>
  )
}

export function Screen({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <motion.section
      className={`panel ${className}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.24 }}
    >
      {children}
    </motion.section>
  )
}

export function Pause({
  choices,
  save,
  audible,
  mute,
  big,
  fullscreen,
}: {
  choices: Choice[]
  save: Save
  audible: boolean
  mute: () => void
  big: boolean
  fullscreen: () => void
}) {
  return (
    <Screen className="pause-view">
      <div className="pause-content">
        <div className="eyebrow flex items-center gap-3">
          <Sun />
          {save.boat >= 0 ? 'Araya Sea' : towns[nearestTown(save.hero)].name} <Filigree flip />
        </div>
        <h2>Paused</h2>
        <MenuList choices={choices} compact />
      </div>
      <footer className="main-footer flex items-center justify-between">
        <Hints />
        <Display {...{ audible, mute, big, fullscreen }} />
      </footer>
    </Screen>
  )
}

export function Heading({ title }: { title: string }) {
  return (
    <header className="panel-heading">
      <div className="eyebrow flex items-center gap-3">
        <Sun />
        Araya <Filigree flip />
      </div>
      <h2>{title}</h2>
    </header>
  )
}

function Stepper({
  value,
  options,
  onStep,
}: {
  value: string
  options: string[]
  onStep: (s: string) => void
}) {
  function step(dir: number) {
    onStep(options[(options.indexOf(value) + dir + options.length) % options.length])
    sound.play('move')
  }
  return (
    <div className="stepper flex items-center justify-between">
      <button aria-label="Previous" onClick={() => step(-1)}>
        <ChevronLeft />
      </button>
      <span>{value}</span>
      <button aria-label="Next" onClick={() => step(1)}>
        <ChevronRight />
      </button>
    </div>
  )
}

function Range({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <label className="slider flex items-center gap-3">
      <input type="range" aria-label={label} value={value} onChange={(e) => onChange(+e.target.value)} />
      {value}
    </label>
  )
}

function Switch({ on, toggle, label }: { on: boolean; toggle: () => void; label: string }) {
  return (
    <button
      aria-label={label}
      role="switch"
      aria-checked={on}
      className="switch flex items-center gap-4"
      onClick={toggle}
    >
      {on ? 'On' : 'Off'}
      <i />
    </button>
  )
}

type SetProps = { settings: Settings; adjust: (changes: Partial<Settings>) => void; exit: () => void }
export function Options({ settings: s, adjust, exit }: SetProps) {
  return (
    <Screen className="text-panel">
      <div className="sheet">
        <Heading title="Settings" />
        <div className="rows">
          <div>
            Sound
            <Switch label="Sound" on={s.sound} toggle={() => adjust({ sound: !s.sound })} />
          </div>
          <div>
            Master volume
            <Range
              label="Master volume"
              value={s.volume}
              onChange={(v) => adjust({ volume: v, sound: v > 0 })}
            />
          </div>
          <div>
            Camera
            <Stepper
              value={s.camera}
              options={['Shoulder', 'First person']}
              onStep={(v) => adjust({ camera: v as Settings['camera'] })}
            />
          </div>
          <div>
            Look sensitivity
            <Range
              label="Look sensitivity"
              value={s.sensitivity}
              onChange={(v) => adjust({ sensitivity: v })}
            />
          </div>
          <div>
            Invert look
            <Switch label="Invert look" on={s.invert} toggle={() => adjust({ invert: !s.invert })} />
          </div>
          <div>
            Graphics
            <Stepper
              value={s.quality}
              options={['Auto', 'Cinematic', 'Balanced', 'Performance']}
              onStep={(v) => adjust({ quality: v as Settings['quality'] })}
            />
          </div>
          <div>
            Control hints
            <Switch label="Control hints" on={s.hints} toggle={() => adjust({ hints: !s.hints })} />
          </div>
        </div>
        <div className="sheet-footer flex justify-between">
          <Back exit={exit} />
          <button className="quiet" onClick={() => adjust(defaults)}>
            Restore defaults
          </button>
        </div>
      </div>
    </Screen>
  )
}

export function Instructions({ exit }: { exit: () => void }) {
  const touch = matchMedia('(pointer:coarse)').matches
  const shortcuts = touch
    ? [
        ['Move and sprint', 'Left stick'],
        ['Look around', 'Drag the scene'],
        ['Tidecall', 'Tap or hold the wave'],
        ['Surge', 'Sun symbol'],
        ['Jump', 'Up arrow'],
        ['Talk, board or interact', 'Tap the prompt'],
        ['Map and pause', 'Top right icons'],
        ['Steer boat', 'Left stick'],
      ]
    : [
        ['Move / steer boat', 'W A S D'],
        ['Look around', 'Mouse drag or arrows'],
        ['Sprint / jump', 'Shift / Space'],
        ['Tidecall', 'Click or F'],
        ['Surge', 'Q'],
        ['Talk, board or interact', 'E'],
        ['Change camera', 'V'],
        ['Map / pause', 'M / Esc'],
      ]
  return (
    <Screen className="text-panel">
      <div className="sheet instructions">
        <Heading title="How to Play" />
        <p>
          You are a guardian of Araya. Conquistadors have landed to enslave your people. Repel the invaders at
          all three villages.
        </p>
        <div className="rows controls">
          {shortcuts.map(([label, key]) => (
            <div key={label}>
              {label}
              <span>{key}</span>
            </div>
          ))}
        </div>
        <p>
          Face an invader and hold Tidecall to send waves of light. A full sun charges Surge, which drives
          back nearby enemies. Awaken the ancient shrines for strength.
        </p>
        <p>
          Swim to any canoe or galleon to take the helm. Follow the gold compass marker to the next shore.
          Progress saves automatically.
        </p>
        <div className="sheet-footer">
          <Back exit={exit} />
        </div>
      </div>
    </Screen>
  )
}

export function Message({ title, detail, choices }: { title: string; detail: string; choices: Choice[] }) {
  return (
    <Screen className="message flex items-center justify-center">
      <div>
        <div className="crest">
          <Filigree />
          <Sun />
          <Filigree flip />
        </div>
        <h2>{title}</h2>
        <p>{detail}</p>
        <div className="message-actions flex justify-center items-center flex-wrap gap-5">
          {choices.map((c, i) => (
            <button key={c.label} autoFocus={i === 0} className={i ? 'quiet' : 'action'} onClick={c.run}>
              {i === 0 && <Glyph />}
              {c.label}
            </button>
          ))}
        </div>
      </div>
    </Screen>
  )
}

export function Loading({ amount }: { amount: number }) {
  const progress = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (progress.current) progress.current.style.width = `${12 + amount * 88}%`
  }, [amount])
  return (
    <Screen className="loading-view flex items-center">
      <div>
        <div className="eyebrow flex items-center gap-3">
          <Sun />
          The archipelago of Araya
        </div>
        <h2>The Landing</h2>
        <p>
          Before dawn, the lookout saw red crosses on the sails. By sunrise, the first boats had reached Aroa.
        </p>
        <div className="load-progress">
          <div ref={progress} />
        </div>
        <small className="flex gap-2 items-center">
          <LoaderCircle size={14} className="animate-spin" />
          Entering the islands
        </small>
      </div>
    </Screen>
  )
}
