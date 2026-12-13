import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Compass,
  ExternalLink,
  Feather,
  Keyboard,
  RotateCcw,
  Settings2,
  Shell,
  SlidersHorizontal,
  Volume2,
  Waves,
  X,
} from 'lucide-react'
import { controls, scenes } from '../content'
import { type Settings } from '../game/world'
import { Ornament } from './Chrome'

export function Dialog({
  label,
  onClose,
  children,
  large = false,
  lock = false,
}: {
  label: string
  onClose: () => void
  children: ReactNode
  large?: boolean
  lock?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`game-dialog ${large ? 'large' : ''}`}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault()
        if (!lock) onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current && !lock) {
          const box = ref.current.getBoundingClientRect()
          if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
            onClose()
        }
      }}
    >
      {!lock && (
        <button className="dialog-close icon-button" onClick={onClose} aria-label="Close dialog">
          <X size={19} />
        </button>
      )}
      {children}
    </dialog>
  )
}

const articles = [
  {
    name: 'The archipelago',
    type: 'World & exploration',
    Icon: Compass,
    art: 0,
    title: 'Six shores. One world.',
    text: 'From Yara and Cayama to the western harbors of Aroa, the islands are connected by open water. Walk the village paths, swim the shallows, or take a vessel from a pier.',
    detail:
      'Set a landmark on your world map to follow its compass bearing. Once you have made landfall, that island becomes a fast-travel destination.',
  },
  {
    name: 'Wildlife & spirits',
    type: 'Original island lore',
    Icon: Shell,
    art: 2,
    title: 'Keepers of the reef',
    text: 'Seabirds wheel above the headlands, and sea turtles drift through the shallows. At the pier on Itabo, a larger, luminous turtle watches the crossing.',
    detail:
      'Approach the reef guardian and interact to record the encounter in your journal. This creature and the sun courts are original fantasy elements, not historical religious practices.',
  },
  {
    name: 'The resistance',
    type: 'People & factions',
    Icon: Feather,
    art: 1,
    title: 'Defenders of the coast',
    text: 'Ina, Arani, and Mai lead the first three village communities. Across the western waters, Iri, Nima, and Amai hold their own shores against the expedition.',
    detail:
      'Each harbor faces two landings. The final party brings its own commander, from Captain Vela on Yara to Admiral Ortes on Itana. Use your equipped weapon and Sunburst alongside local defenders.',
  },
  {
    name: 'Historical context',
    type: 'History & inspiration',
    Icon: BookOpen,
    art: 0,
    title: 'An age of crossings',
    text: 'Indigenous Caribbean peoples navigated between islands in dugout canoes, spun cotton, and cultivated manioc. These traditions long predate the arrival of European sailing ships.',
    detail:
      'Tideborn is a fictional adventure inspired by the early sixteenth-century Caribbean, not a reconstruction of a particular community or event. Indigenous Caribbean cultures and communities continue today.',
  },
]
export function FieldGuide({ onClose }: { onClose: () => void }) {
  const [selected, setSelected] = useState(0)
  const a = articles[selected]
  return (
    <Dialog label="Field guide" onClose={onClose} large>
      <div className="dialog-heading">
        <span className="eyebrow">
          <BookOpen size={13} />
          Explorer's companion
        </span>
        <h2>Field guide</h2>
      </div>
      <div className="guide-body">
        <nav aria-label="Field guide chapters">
          {articles.map(({ name, Icon }, i) => (
            <button className={selected === i ? 'active' : ''} onClick={() => setSelected(i)} key={name}>
              <Icon size={17} />
              <span>{name}</span>
              <ChevronRight size={12} />
            </button>
          ))}
        </nav>
        <article key={selected}>
          <img className="guide-image" src={scenes[a.art].image} alt={scenes[a.art].alt} />
          <div className="eyebrow">{a.type}</div>
          <h3>{a.title}</h3>
          <p>{a.text}</p>
          <p>{a.detail}</p>
          {selected === 3 && (
            <a
              className="source-link"
              href="https://americanindian.si.edu/nk360/pdf/Taino-Gallery-Guide-English.pdf"
              target="_blank"
              rel="noreferrer"
            >
              Smithsonian: Native Caribbean heritage <ExternalLink size={12} />
            </a>
          )}
        </article>
      </div>
    </Dialog>
  )
}

export function ControlsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog label="Game controls" onClose={onClose}>
      <div className="dialog-heading">
        <span className="eyebrow">
          <Keyboard size={14} />
          How to play
        </span>
        <h2>Controls</h2>
        <p>Your guide to the islands, on foot and at sea.</p>
      </div>
      <div className="controls-list">
        {controls.map(([key, label]) => (
          <div key={key}>
            <span>{label}</span>
            <kbd>{key}</kbd>
          </div>
        ))}
      </div>
      <div className="dialog-note">
        On touch screens, use the movement stick, drag to look, and tap the action buttons.
      </div>
      <button className="gold-button wide" onClick={onClose}>
        Return
        <ArrowRight size={15} />
      </button>
    </Dialog>
  )
}

export function SettingsDialog({
  settings,
  onChange,
  onClose,
  onReset,
}: {
  settings: Settings
  onChange: (s: Settings) => void
  onClose: () => void
  onReset: () => void
}) {
  const [tab, setTab] = useState('Display')
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v })
  const toggle = (key: 'monitor' | 'hints' | 'sound' | 'invert', label: string, detail: string) => (
    <div className="setting-row">
      <div>
        <strong>{label}</strong>
        <small>{detail}</small>
      </div>
      <button
        className={`switch ${settings[key] ? 'on' : ''}`}
        role="switch"
        aria-checked={settings[key]}
        aria-label={label}
        onClick={() => set(key, !settings[key])}
      >
        <i />
      </button>
    </div>
  )
  return (
    <Dialog label="Settings" onClose={onClose}>
      <div className="dialog-heading">
        <span className="eyebrow">
          <SlidersHorizontal size={13} />
          Personalize your journey
        </span>
        <h2>Settings</h2>
      </div>
      <div className="line-tabs settings-tabs">
        {[
          { name: 'Display', Icon: Settings2 },
          { name: 'Audio', Icon: Volume2 },
          { name: 'Gameplay', Icon: Waves },
        ].map(({ name, Icon }) => (
          <button key={name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}>
            <Icon size={14} />
            {name}
          </button>
        ))}
      </div>
      <div className="settings-content">
        {tab === 'Display' ? (
          <>
            <div className="setting-block">
              <strong>Graphics quality</strong>
              <small>Balance detail, shadows, and rendering resolution.</small>
              <div className="segment-group">
                {(['Performance', 'Auto', 'High'] as const).map((q) => (
                  <button
                    key={q}
                    onClick={() => set('quality', q)}
                    className={settings.quality === q ? 'active' : ''}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
            <div className="setting-row">
              <div>
                <strong>Frame-rate target</strong>
                <small>Limited by your display and hardware.</small>
              </div>
              <select
                aria-label="Frame-rate target"
                value={settings.targetFps}
                onChange={(e) => set('targetFps', Number(e.target.value))}
              >
                <option value={60}>60 FPS</option>
                <option value={120}>120 FPS</option>
                <option value={160}>160 FPS</option>
              </select>
            </div>
            {toggle('monitor', 'Performance monitor', 'Show measured frame rate while playing.')}
          </>
        ) : tab === 'Audio' ? (
          <>
            {toggle('sound', 'Ambient sound', 'Island soundscape, music, and game effects.')}
            <div className="setting-block">
              <div className="range-label">
                <strong>Master volume</strong>
                <span>{settings.volume}%</span>
              </div>
              <input
                type="range"
                aria-label="Master volume"
                min="0"
                max="100"
                value={settings.volume}
                onChange={(e) => set('volume', +e.target.value)}
              />
            </div>
          </>
        ) : (
          <>
            {toggle('hints', 'Control hints', 'Show contextual keyboard guidance.')}
            {toggle('invert', 'Invert camera', 'Reverse vertical look movement.')}
            <div className="setting-block">
              <div className="range-label">
                <strong>Look sensitivity</strong>
                <span>{settings.sensitivity}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                aria-label="Look sensitivity"
                value={settings.sensitivity}
                onChange={(e) => set('sensitivity', +e.target.value)}
              />
            </div>
            <button className="reset-button" onClick={onReset}>
              <RotateCcw size={13} />
              Start a new journey
            </button>
          </>
        )}
      </div>
      <div className="settings-saved">
        <Check size={12} />
        Settings saved automatically
      </div>
      <button className="gold-button wide" onClick={onClose}>
        Apply & return
        <ArrowRight size={15} />
      </button>
    </Dialog>
  )
}

export function Interlude({
  label,
  title,
  description,
  children,
  onClose,
  lock = false,
}: {
  label: string
  title: string
  description: string
  children: ReactNode
  onClose: () => void
  lock?: boolean
}) {
  return (
    <Dialog label={title} onClose={onClose} lock={lock}>
      <div className="interlude">
        <span className="eyebrow">
          <span className="small-diamond" />
          {label}
        </span>
        <h2>{title}</h2>
        <Ornament />
        <p>{description}</p>
        <div className="interlude-actions">{children}</div>
      </div>
    </Dialog>
  )
}
