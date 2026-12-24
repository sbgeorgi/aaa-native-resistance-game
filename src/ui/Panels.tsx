import { HarbourBoard, Seamanship } from './water/Harbour'
import { useEffect, useRef, useState } from 'react'
import {
  Anchor,
  BookOpen,
  ChevronRight,
  Clock,
  Cloud,
  Compass,
  Copy,
  Download,
  FileUp,
  Keyboard,
  LogOut,
  Map as MapIcon,
  Moon,
  PackageOpen,
  Play,
  RotateCcw,
  Save,
  ScrollText,
  Settings as Cog,
  ShipWheel,
  Sun as Sunrise,
} from 'lucide-react'
import { Atlas } from './Atlas'
import { Pack } from './Pack'
import { GLYPH } from './ZoneStar'
import { lookOf, openLooks } from '@/game/look'
import { isCompactDevice } from '@/game/compact'
import { Codex, Journal } from './Journal'
import { Sun, Heading, Close, GoldDiamond, Key, Stepper } from './Ornaments'
import { useModalFocus } from './useModalFocus'
import { ScreenRow, ScreenSwitch } from './PhoneScreen'
import { isPhone } from '@/game/phone-screen'
import { Threshold, goods } from './delve/Threshold'
import { hoardCaches } from '@/game/delve/rules'
import { BoonChoice } from './delve/Boon'
import { Tally } from './delve/Tally'
import { header } from '@/game/places'
import { add, areaLevel, duration, getTitle, has, validJourney, type Journey } from '@/game/journey'
import { TIDE_TIERS } from '@/game/progression'
import { campaign, dialogueNames, options } from '@/game/missions'
import { place, islands } from '@/game/world'
import { binds, defaults, keyLabel, vessels, type Action, type Settings } from '@/game/catalog'
import { COMBOS, ZONES, ZONE_KEYS, type Zone } from '@/game/zones'
import { NAMED_ISLES, bindProblem, hullLabel, isAdvance, travelReason, vesselLock, zoomHint } from '@/game/ui-rules'
import { sound } from '@/game/sound'
import { VERSION } from '@/game/version'
import { RESOLUTIONS } from '@/game/governor'
import { DrawnSize } from './DrawnSize'
import type { Engine } from '@/game/engine'
import type { Overlay, Panel } from '@/game/simulation'

export type PanelProps = {
  panel: Overlay
  game: Engine | null
  j: Journey | null
  options: Settings
  configure: (v: Settings) => void
  open: (p: Overlay) => void
  close: () => void
  finish: (answer?: string) => void
  home: () => void
  recover: (j: Journey) => void
  refresh: () => void
  fullscreen: () => void
  fs: boolean
  note: (message: string) => void
  version: number
}
const headings: Record<Panel, [string, string]> = {
  atlas: ['Navigator’s chart', 'World Atlas'],
  journal: ['Amana’s record', 'Journal'],
  market: ['Harbor exchange', 'Market'],
  storage: ['Stores of the isles', 'Storage'],
  inventory: ['Amana · Harbor pilot', 'Inventory'],
  codex: ['Lore of the isles', 'Codex'],
  settings: ['Tideborn', 'Settings'],
  controls: ['Command list', 'Controls'],
  backup: ['Your progress', 'Journey saves'],
  credits: ['Sovereign Isles', 'Credits'],
  rest: ['Camp', 'Rest at the fire'],
  sail: ['Boatyard', 'Set sail'],
  dialogue: ['', ''],
  puzzle: ['', ''],
  shipName: ['', 'Name your ship'],
  defeat: ['', 'Defeated'],
  pause: ['', ''],
  confirm: ['', ''],
  delve: ['', 'Temple door'],
  boon: ['', 'Choose a boon'],
  tally: ['', 'Back to the light'],
  harbour: ['Races, fish, dives and hunts', 'Harbour board'],
  result: ['', ''], // the practice screen draws it
}

function SettingsMenu({ options: o, configure, open, fullscreen, fs, j }: PanelProps) {
  const act = j ? (campaign[j.mission]?.act ?? 5) : 0, looks = openLooks(act, o.look), story = `Story · ${lookOf({}, act)}`
  const switcher = (label: string, k: 'labels' | 'toggle' | 'motion' | 'sound' | 'largeText' | 'calmSea' | 'numbers') => (
    <div className="setting">
      <span>{label}</span>
      <button
        className="switch"
        role="switch"
        aria-label={label}
        aria-checked={o[k]}
        onClick={() => {
          configure({ ...o, [k]: !o[k] })
          if (k === 'sound' && !o.sound) {
            sound.unlock()
            sound.play('bell')
          }
        }}
      >
        <i />
      </button>
    </div>
  )
  const range = (label: string, k: 'sensitivity' | 'volume') => (
    <label className="setting">
      <span>{label}</span>
      <div className="range">
        <input
          type="range"
          min="0"
          max="100"
          value={o[k]}
          onChange={(e) => configure({ ...o, [k]: Number(e.currentTarget.value) })}
        />
        <b>{o[k]}</b>
      </div>
    </label>
  )
  return (
    <div className="settings-page">
      <div className="settings-scroll">
        <section>
          <h3>Gameplay</h3>
          {isPhone() && <ScreenRow value={o.screen} pick={(screen) => configure({ ...o, screen })} />}
          <div className="setting">
            <span>Difficulty</span>
            <Stepper
              options={['Story', 'Normal', 'Hard']}
              name="difficulty"
              value={o.difficulty}
              change={(difficulty) => configure({ ...o, difficulty })}
            />
          </div>
          {switcher('Objective markers', 'labels')}
          {switcher('Combat numbers', 'numbers')}
          {switcher('Large subtitles', 'largeText')}
          {switcher('Toggle sprint and crouch', 'toggle')}
          {switcher('Calm sea · no breath limit', 'calmSea')}
          {range('Camera sensitivity', 'sensitivity')}
        </section>
        <section>
          <h3>Display & sound</h3>
          <div className="setting">
            <span>Visual quality</span>
            <Stepper
              name="quality"
              options={['Performance', 'Balanced', 'Cinematic']}
              value={o.quality}
              change={(quality) => configure({ ...o, quality })}
            />
          </div>
          {!isCompactDevice() && <div className="setting">
            <span>Resolution<DrawnSize /></span>
            <Stepper name="resolution" options={RESOLUTIONS} value={o.resolution ?? 'Auto'} change={(resolution) => configure({ ...o, resolution })} />
          </div>}
          <div className="setting">
            <span>Art style{o.quality === 'Performance' ? ' · from Balanced up' : ''}</span>
            <Stepper
              name="art style"
              options={[story, ...looks.slice(1)]}
              value={looks.includes(o.look) && o.look !== 'Story' ? o.look : story}
              change={(look) => configure({ ...o, look: look === story ? 'Story' : look })}
            />
          </div>
          {switcher('Camera motion', 'motion')}
          <div className="setting">
            <span>Fullscreen</span>
            <button
              className="switch"
              role="switch"
              aria-label="Fullscreen"
              aria-checked={fs}
              onClick={fullscreen}
            >
              <i />
            </button>
          </div>
          {switcher('Game audio', 'sound')}
          {range('Master volume', 'volume')}
        </section>
      </div>
      <div className="settings-nav">
        <button onClick={() => open({ type: 'controls' })}>
          <Keyboard />
          Controls
        </button>
        <button onClick={() => open({ type: 'backup' })}>
          <Save />
          Journey saves
        </button>
        <button onClick={() => open({ type: 'credits' })}>
          <ScrollText />
          Credits
        </button>
        <button
          className="muted"
          onClick={() =>
            open({
              type: 'confirm',
              title: 'Reset settings?',
              lines: ['Quality, difficulty, sound and display return to their defaults. Your key bindings are kept.'],
              finish: () => configure({ ...defaults, binds: o.binds, coached: o.coached, tips: o.tips, screen: o.screen }),
            })
          }
        >
          <RotateCcw />
          Reset settings
        </button>
      </div>
    </div>
  )
}
const labels: Record<Action, string> = {
  forward: 'Forward / raise sail',
  back: 'Back / lower sail',
  left: 'Left',
  right: 'Right',
  sprint: 'Sprint / full sail',
  jump: 'Jump / glide / kick off walls',
  interact: 'Interact / board / leave',
  dive: 'Dive / grapple',
  dodge: 'Dodge / Tide Step',
  crouch: 'Crouch / slide from a sprint',
  tidecall: 'Tidecall',
  sunburst: 'Sunburst',
  vision: 'Spirit Vision',
  call: 'Conch Call',
  storm: 'Unbound Storm',
  lock: 'Focus opponent',
  target: 'Focus the next opponent',
  kick: 'Front kick (also the middle mouse button)',
  camera: 'First person',
  eat: 'Eat',
  atlas: 'Atlas',
  journal: 'Journal',
  inventory: 'Inventory',
  pause: 'Pause',
  slot1: 'Action bar 1',
  slot2: 'Action bar 2',
  slot3: 'Action bar 3',
  slot4: 'Action bar 4',
  swap: 'Next weapon',
}
const ZONE_NAMES: Record<Zone, string> = { top: 'Overhead', left: 'Left', right: 'Right', low: 'Low', thrust: 'Thrust' }
function Controls({ options: o, configure }: PanelProps) {
  const [held, setHeld] = useState<Action | null>(null)
  const [refused, setRefused] = useState('') // shown on the armed row, not as a toast across the screen
  useEffect(() => {
    if (!held) return
    const bind = (e: KeyboardEvent) => {
      e.stopImmediatePropagation()
      e.preventDefault()
      const key = e.key.toLowerCase()
      if (key === 'escape') {
        setHeld(null)
        return
      }
      const problem = e.ctrlKey || e.altKey || e.metaKey ? 'Choose a key without Ctrl, Alt, or Cmd.' : bindProblem(o.binds, held, key)
      if (problem) {
        setRefused(problem)
        return
      }
      configure({ ...o, binds: { ...o.binds, [held]: key } })
      setHeld(null)
    }
    window.addEventListener('keydown', bind, true)
    return () => window.removeEventListener('keydown', bind, true)
  }, [held, configure, o])
  return (
    <div className="scroll-body">
      <div className="stat-info">
        Drag to look or use the arrow keys. Click to strike, hold to charge, and right-click to guard.
        Click a chest to walk to it and open it. Use the
        wheel or {keyLabel(o.binds.swap)} to change weapon, and {(['slot1', 'slot2', 'slot3', 'slot4'] as const).map((k) => keyLabel(o.binds[k])).join(' ')} for the action
        bar. {keyLabel(o.binds.atlas)} opens and closes the map. Select a control to rebind it. Esc cancels.
      </div>
      <section className="combat-guide" aria-label="Combat">
        <h3>Combat</h3>
        <div className="zone-keys" aria-label="Zone keys, fixed">
          {ZONES.map((z) => (
            <span key={z}>
              <b aria-hidden>{GLYPH[z]}</b> {ZONE_NAMES[z]} <Key>{ZONE_KEYS[z].toUpperCase()}</Key>
            </span>
          ))}
        </div>
        <ul>
          <li>
            Aim a zone with its key, a mouse flick toward it, or a thumb drag from Strike. The star shows your zone in
            gold, an incoming swing in red, and a foe guard in orange.
          </li>
          <li>Guard with right-click. Match the side of the incoming swing; a guard raised just before the hit parries.</li>
          <li>Hold Strike to charge a heavy swing, then release. A heavy windup shows HEAVY · DODGE: dodge it.</li>
          <li>Riposte: after a parry, your next strike lands double.</li>
          <li>Takedown: a light strike on a staggered foe up close ignores their guard.</li>
        </ul>
        <h4>Finishers</h4>
        <ul className="combos">
          {COMBOS.map((c) => (
            <li key={c.id}>
              <b>{c.name}</b> {c.seq.map((z) => GLYPH[z]).join(' ')}
            </li>
          ))}
        </ul>
      </section>
      <div className="bindings">
        {(Object.keys(labels) as Action[]).map((n) => (
          <button key={n} onClick={() => { setRefused(''); setHeld(n) }}>
            {labels[n]}
            {n === held && refused && <small className="bind-problem" role="alert">{refused}</small>}
            <Key>{n === held ? 'Press a key' : keyLabel(o.binds[n])}</Key>
          </button>
        ))}
      </div>
      <button
        className="subtle-link"
        onClick={() => {
          configure({ ...o, binds })
          setHeld(null)
        }}
      >
        Reset bindings
      </button>
    </div>
  )
}
function download(data: unknown, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.download = 'tideborn-' + name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
function Backup({ j, note, recover, open }: PanelProps) {
  const [code, setCode] = useState(''),
    [busy, setBusy] = useState(false),
    [generated, setGenerated] = useState(false),
    file = useRef<HTMLInputElement>(null)
  const verify = (data: unknown) => {
    if (!validJourney(data)) {
      note('This file is not a valid journey.')
      return
    }
    open({
      type: 'confirm',
      title: 'Restore this journey?',
      lines: [
        `${getTitle(data)} · ${duration(data.playtimeMs)} · Level ${data.level}`,
        'This replaces your current local journey.',
      ],
      finish: () => recover(data),
    })
  }
  async function request(snapshot?: Journey) {
    try {
      setBusy(true)
      const res = await fetch('/api/voyage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot ? { snapshot } : { code: code.trim() }),
      })
      const body = await res.json()
      if (!res.ok) {
        note(body.error || 'Unable to use this code.')
        return
      }
      if (snapshot) {
        setGenerated(true)
        setCode(body.code)
      } else verify(body.snapshot)
    } catch {
      note('Can’t reach the service. Try a file backup instead.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="backup scroll-body">
      <section>
        <h3>On this device</h3>
        <p>
          Your journey saves to this browser automatically. Download a file to keep your own copy.
        </p>
        {j && (
          <div className="save-card">
            {/* eslint-disable-next-line @next/next/no-img-element -- static art */}
            <img src="/ui/kit/sun.webp" alt="" />
            <div>
              <h3>{getTitle(j)}</h3>
              <p>
                Level {j.level} · {duration(j.playtimeMs)} · {islands[j.home].name}
              </p>
            </div>
          </div>
        )}
        <div className="stack-actions">
          <button className="secondary" disabled={!j} onClick={() => download(j, 'journey')}>
            <Download />
            Export journey
          </button>
          <button className="secondary" onClick={() => file.current?.click()}>
            <FileUp />
            Import journey
          </button>
        </div>
        <button className="subtle-link" disabled={!j} onClick={() => download(j?.missionTimes, 'playtime')}>
          Export playtime
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              if (f.size > 1_000_000) throw new Error()
              verify(JSON.parse(await f.text()))
            } catch {
              note('Unable to read that file.')
            }
            e.target.value = ''
          }}
        />
      </section>
      <section>
        <h3>Optional online backup</h3>
        <p>Store a copy on this server. Keep your code private. Anyone with it can load the copy.</p>
        <button disabled={!j || busy} className="secondary" onClick={() => j && request(j)}>
          <Cloud />
          Create recovery code
        </button>
        <div className="field-row">
          <input
            aria-label="Recovery code"
            placeholder="Enter recovery code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setGenerated(false)
            }}
            maxLength={64}
          />
          {generated && (
            <button
              aria-label="Copy recovery code"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(code)
                  note('Recovery code copied.')
                } catch {
                  note('Select the code to copy it.')
                }
              }}
            >
              <Copy />
            </button>
          )}
        </div>
        {generated ? (
          <p>Backup created. Save this code somewhere safe.</p>
        ) : (
          <button className="primary" disabled={!code.trim() || busy} onClick={() => request()}>
            Restore by code
          </button>
        )}
      </section>
    </div>
  )
}
function Credits() {
  return (
    <div className="credits scroll-body">
      {/* eslint-disable-next-line @next/next/no-img-element -- static art */}
      <img className="credits-crest" src="/ui/kit/crest.webp" alt="" />
      <h2>Tideborn: Sovereign Isles</h2>
      <p>
        An original historical fantasy following Amana, her family, and the coastal communities of a fictional
        archipelago. It is inspired by Taíno culture, not a reconstruction. The Taíno are Indigenous peoples
        of the Caribbean. Their communities and descendants are alive today.
      </p>
      <p>
        <a
          href="https://americanindian.si.edu/nk360/pdf/Taino-Gallery-Guide-English.pdf"
          target="_blank"
          rel="noreferrer"
        >
          Smithsonian · Taíno gallery guide ↗
        </a>
      </p>
      <h3>Sources & craft</h3>
      <p>
        Campaign and original models from the four{' '}
        <a href="https://github.com/sbgeorgi/aaa-native-resistance-game" target="_blank" rel="noreferrer">
          Tideborn & Araya iterations ↗
        </a>
        . New modeling in Blender, rendered in Three.js. Character portraits and cinematic vistas are
        illustrations.
      </p>
      <p>
        Island relief adapted from{' '}
        <a
          href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
          target="_blank"
          rel="noreferrer"
        >
          Mapzen Terrain Tiles ↗
        </a>{' '}
        including SRTM and GMTED2010, USGS / NASA. Horizontal and vertical scales are compressed. Shorelines,
        settlements, and subterranean ruins are fictional.
      </p>
      <p>
        Temple surfaces, props and rocks from{' '}
        <a href="https://polyhaven.com" target="_blank" rel="noreferrer">
          Poly Haven ↗
        </a>{' '}
        (CC0 1.0). The coral, slate and basalt walls use{' '}
        <a href="https://www.pexels.com/license/" target="_blank" rel="noreferrer">
          Pexels ↗
        </a>{' '}
        photographs by Francesco Paggiaro, Alfo Medeiros, Eva Bronzini, Tim Mossholder, Detlef Hansmann, Karola G,
        Kris Møklebust and Jordan Coleman. The temple paintings, mural and several stone textures are AI-generated.
      </p>
    </div>
  )
}

function Dialogue({ panel, finish, options: settings }: PanelProps) {
  const lines = panel.lines || [],
    [idx, setIdx] = useState(0),
    [answer, setAnswer] = useState(0),
    choice = panel.choice,
    opts = choice ? options(choice) : []
  const last = idx === lines.length - 1,
    hold = useRef(0),
    ring = useRef<SVGSVGElement>(null),
    skipped = useRef(false)
  const [speaker, text] = (lines[idx] || '').split('|'),
    portrait = dialogueNames[speaker]
  const still =
    speaker === 'The Reef Guardian' || speaker === 'A whisper' || speaker === 'A vision'
      ? 'itabo'
      : speaker === 'Twelve years earlier' ||
          speaker === 'A memory' ||
          speaker === 'The last wave' ||
          speaker === 'The horizon'
        ? 'ceniza'
        : speaker === 'The Living Tide' || speaker === 'Below deck' || speaker === 'The Herald'
          ? 'itana'
          : speaker === 'One Tide' ||
              speaker === 'The Tide Remembers' ||
              speaker === 'Tideborn: Sovereign Isles'
            ? 'aroa'
            : ''
  const next = () => {
    if (last) finish(opts[answer]?.flag)
    else {
      setIdx((n) => n + 1)
      sound.play('hover')
    }
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (opts.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft'))
        setAnswer((n) => (n + (e.key === 'ArrowRight' ? 1 : opts.length - 1)) % opts.length)
      if (!isAdvance(settings.binds, e.key)) return
      e.preventDefault()
      skipped.current = false
      clearTimeout(hold.current)
      // classList, not state: a re-render would run the effect cleanup and cancel this timer
      if (!last) ring.current?.classList.add('on')
      hold.current = window.setTimeout(() => {
        ring.current?.classList.remove('on')
        if (!last) {
          setIdx(lines.length - 1)
          skipped.current = true
        }
      }, 900)
    }
    const up = (e: KeyboardEvent) => {
      if (!isAdvance(settings.binds, e.key)) return
      e.preventDefault()
      ring.current?.classList.remove('on')
      if (!hold.current) return
      clearTimeout(hold.current)
      hold.current = 0
      if (!skipped.current) next()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      clearTimeout(hold.current)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  })
  const box = useRef<HTMLDivElement>(null)
  useModalFocus(box)
  return (
    <div ref={box} tabIndex={-1} className="dialogue-layer" role="dialog" aria-modal="true" aria-label="Conversation">
      {still && (
        <div
          className="memory-still"
          key={still}
          style={{
            backgroundImage: `linear-gradient(transparent 44%,#07171685 65%,#041114f7),url(/scenes/${still}.jpg)`,
          }}
        />
      )}
      <div className="dialogue-caption">
        {panel.title}
        <span>
          {idx + 1} / {lines.length}
        </span>
      </div>
      <div className="speech">
        <div className="dialogue-main" key={idx}>
          {portrait !== undefined ? (
            <div
              aria-hidden
              className="portrait"
              style={{
                backgroundImage: `url(/art/${portrait > 5 ? 'rivals' : 'voices'}.jpg)`,
                backgroundPosition: `${(portrait % 3) * 50}% ${portrait % 6 > 2 ? 100 : 0}%`,
              }}
            />
          ) : (
            <Sun />
          )}
          <div className="dialogue-line">
            <h2>
              <GoldDiamond size={15} />
              {speaker}
            </h2>
            <p>{text}</p>
          </div>
        </div>
        <div className="dialogue-actions">
          {last && choice ? (
            <>
              <small className="choose-hint">← → choose · Enter confirm</small>
              {opts.map((opt, k) => (
                <button
                  key={k}
                  aria-pressed={answer === k}
                  className={answer === k ? 'primary' : 'secondary'}
                  onMouseEnter={() => setAnswer(k)}
                  onClick={() => finish(opt.flag)}
                >
                  {opt.label}
                </button>
              ))}
            </>
          ) : (
            <>
              {!last && (
                <button className="skip" onClick={() => setIdx(lines.length - 1)}>
                  Skip to end
                </button>
              )}
              <button className="advance-line" onClick={next} aria-label={last ? 'Finish' : 'Continue'}>
                <Key>Enter</Key>
                {last ? 'Finish' : 'Continue'}
                <svg ref={ring} className="hold-ring" viewBox="0 0 36 36" aria-hidden>
                  <circle cx="18" cy="18" r="15" pathLength="100" />
                </svg>
                <ChevronRight />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
function Pause({ j, game, close, open, home, options: o, configure }: PanelProps) {
  const saved = game?.sim.savedAt
  const box = useRef<HTMLDivElement>(null)
  useModalFocus(box)
  return (
    <div ref={box} tabIndex={-1} className="pause-layer" role="dialog" aria-modal="true" aria-label="Game paused">
      <nav>
        <Sun />
        <p className="eyebrow">Tideborn · Sovereign Isles</p>
        <h1>Paused</h1>
        <div className="pause-location">
          {j ? getTitle(j) : ''} · {j ? duration(j.playtimeMs) : ''}
          {saved ? ' · Saved ' + new Date(saved).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
        </div>
        <button className="resume" onClick={close}>
          <Play />
          Resume
        </button>
        {(
          [
            ['atlas', 'Map', MapIcon],
            ['journal', 'Journal', BookOpen],
            ['inventory', 'Inventory', PackageOpen],
            ['codex', 'Codex', ScrollText],
            ['controls', 'Controls', Keyboard],
            ['settings', 'Settings', Cog],
            ['backup', 'Journey saves', Cloud],
          ] as const
        ).map(([id, name, Icon]) => (
          <button key={id} onClick={() => open({ type: id })}>
            <Icon />
            {name}
          </button>
        ))}
        <button
          onClick={() => home()}
        >
          <LogOut />
          Save & return to title
        </button>
      </nav>
      {isPhone() && <ScreenSwitch value={o.screen} pick={(screen) => configure({ ...o, screen })} />}
      <Close onClick={close} />
    </div>
  )
}
function StoneDial({ panel, finish }: PanelProps) {
  const n = panel.value || 0,
    goal = [(n + 1) % 4, (n + 3) % 4, (n + 2) % 4],
    names = ['north', 'east', 'south', 'west']
  const [dials, set] = useState([0, 0, 0]),
    [attempts, tryAgain] = useState(0)
  const align = () => {
    if (dials.every((v, i) => v === goal[i])) finish()
    else {
      tryAgain((n) => n + 1)
      sound.play('hurt')
    }
  }
  return (
    <>
      <div className="eyebrow">Stone inscription</div>
      <h2>{panel.title}</h2>
      <p>
        “The first light turns {names[goal[0]]}. The second faces {names[goal[1]]}. The youngest looks{' '}
        {names[goal[2]]}.”
      </p>
      <div className="stone-dials">
        {dials.map((d, k) => (
          <button
            key={k}
            aria-label={`Turn stone ${k + 1}, now ${names[d]}`}
            onClick={() => {
              set(dials.map((v, i) => (k === i ? (v + 1) % 4 : v)))
              sound.play('hover')
            }}
          >
            <span style={{ rotate: `${d * 90}deg` }}>
              <Sun />
              <i />
            </span>
            <small>{names[d]}</small>
          </button>
        ))}
      </div>
      {attempts > 0 && <p>The stone hums. Try a different alignment.</p>}
      <button className="primary" onClick={align}>
        Awaken the disc
      </button>
      {attempts >= 3 && (
        <button className="subtle-link" onClick={() => finish()}>
          Skip puzzle
        </button>
      )}
    </>
  )
}
function PromptPanel(props: PanelProps) {
  const { j, game, panel, finish, close, note, refresh } = props
  const [hour, setHour] = useState(7),
    [name, setName] = useState('Free Tide'),
    type = panel.type
  const ship = j?.ship
  const box = useRef<HTMLElement>(null)
  useModalFocus(box)
  return (
    <div className="prompt-layer">
      <section ref={box} tabIndex={-1} className="prompt-card" role="dialog" aria-modal="true" aria-label={(type !== 'delve' && panel.title) || headings[type][1]} data-type={type} data-night={type === 'rest' && (hour < 6 || hour > 18) ? '' : undefined}>
        {type !== 'defeat' && type !== 'boon' && <Close onClick={close} />}
        {type === 'puzzle' ? (
          <StoneDial {...props} />
        ) : type === 'confirm' ? (
          <>
            <Sun />
            <h2>{panel.title}</h2>
            {panel.lines?.map((l) => (
              <p key={l}>{l}</p>
            ))}
            <div className="stack-actions">
              <button className="secondary" onClick={close}>
                Cancel
              </button>
              <button className="primary" onClick={() => finish()}>
                Confirm
              </button>
            </div>
          </>
        ) : !game || !j || !ship ? null : type === 'delve' ? (
          <Threshold {...props} />
        ) : type === 'boon' ? (
          <BoonChoice {...props} />
        ) : type === 'tally' ? (
          <Tally {...props} />
        ) : type === 'rest' ? (
          <>
            <Clock />
            <h2>Rest at the fire</h2>
            <p>Restore vitality, spirit and stamina. Choose when to wake.</p>
            <div className="rest-hour">
              {hour < 6 || hour > 18 ? <Moon /> : <Sunrise />}
              {String(hour).padStart(2, '0')}:00
            </div>
            <input
              type="range"
              min="0"
              max="23"
              aria-label="Wake hour"
              value={hour}
              onChange={(e) => setHour(Number(e.target.value))}
            />
            <button
              className="primary"
              onClick={() => {
                game.sim.rest(hour)
                close()
              }}
            >
              Rest until {String(hour).padStart(2, '0')}:00
            </button>
          </>
        ) : type === 'shipName' ? (
          <>
            <ShipWheel />
            <h2>A name for our ship</h2>
            <input
              className="text-field"
              aria-label="Ship name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={22}
            />
            <button className="primary" onClick={() => finish(name)}>
              Claim the helm
            </button>
          </>
        ) : type === 'sail' ? (
          <>
            <Anchor />
            <div className="eyebrow">{islands[panel.value ?? 0].name} harbor</div>
            <h2>Set sail</h2>
            <p>Choose a vessel. Use {keyLabel(j.settings.binds.interact)} to step ashore.</p>
            <div className="boat-options">
              {vessels.slice(0, 5).map((v, i) => {
                const available =
                  i === 0 ||
                  (i === 1 && has(j, 'cayama_free')) ||
                  (i === 2 && has(j, 'quest_1_done')) ||
                  (i === 3 && j.ship.type === 3) ||
                  (i === 4 && has(j, 'ship_caravel'))
                return (
                  <button
                    disabled={!available}
                    key={v.name}
                    onClick={() => {
                      game.sim.board(i, place(panel.value ?? 0, 0, i >= 4 ? -26 : i === 3 ? -21 : -18)) // a long hull starts clear of the deck
                      close()
                    }}
                  >
                    <span>{i === 4 ? ship.name : v.name}</span>
                    <small>
                      {available
                        ? `${v.speed + ship.tiers[1]} m/s  ·  ${v.hull + 100 * ship.tiers[0]} hull`
                        : vesselLock[i]}
                    </small>
                    <ChevronRight />
                  </button>
                )
              })}
            </div>
            {has(j, 'cayama_free') && (
              <>
                <p>Shipwright · 2 hardwood + 1 cotton cord per tier. Each upgrade also applies to every vessel.</p>
                <div className="stack-actions">
                  {['Hull', 'Sails', 'Surge'].map((l, i) => (
                    <button
                      key={i}
                      className="secondary"
                      disabled={(j.inventory.wood || 0) < 2 || !j.inventory.cord || ship.tiers[i] >= 3}
                      onClick={() => {
                        ship.tiers[i]++
                        add(j.inventory, 'wood', -2)
                        add(j.inventory, 'cord', -1)
                        refresh()
                        note(l + ' upgraded.')
                      }}
                    >
                      <span className="btn-two">
                        {hullLabel(l, ship.tiers[i], j.inventory.wood || 0, j.inventory.cord || 0).map((t, n) =>
                          n ? <small key={n}>{t}</small> : t,
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <Sun />
            <h2>The resistance endures</h2>
            <p>
              {game?.sim.delve?.run
                ? `You wake at the temple door. A fall halves your hoard: ${goods(game.sim.delve.run.gold, hoardCaches(game.sim.delve.run))} left.`
                : 'You wake beside a familiar fire. Your story and belongings are safe.'}
            </p>
            {game?.sim.defeat && (
              <ul className="defeat-notes">
                {game.sim.defeat.source && <li>Struck down by {game.sim.defeat.source}</li>}
                {game.sim.defeat.progress && <li>Fight progress reset ({game.sim.defeat.progress})</li>}
                <li>Returned to {game.sim.defeat.place}</li>
              </ul>
            )}
            <button className="primary" onClick={() => finish()}>
              Stand again
            </button>
          </>
        )}
      </section>
    </div>
  )
}
// Atlas Tide tier selector (SPEC2 §3.4, §9.1): only unlocked tiers are enabled. The tier is the whole world's: it sets the level of every
// island (patrols.ts landBand). AL = the area level where you stand
function TideTier({ j, game, refresh, close, note }: Pick<PanelProps, 'game' | 'refresh' | 'close' | 'note'> & { j: Journey }) {
  const tier = TIDE_TIERS[j.tide.tier]
  return (
    <span role="group" aria-label="Tide tier">
      {TIDE_TIERS.map((t) => (
        <button
          key={t.id}
          aria-pressed={j.tide.tier === t.id}
          disabled={!has(j, t.unlockFlag ?? '')}
          title={t.unlockFlag && !has(j, t.unlockFlag) ? (t.id === 1 ? 'Finish the campaign' : `Defeat ${TIDE_TIERS[t.id - 1].trialBoss}`) : undefined}
          style={{ color: j.tide.tier === t.id ? 'var(--gold)' : undefined }}
          onClick={() => {
            j.tide.tier = t.id
            refresh()
          }}
        >
          {t.name}
        </button>
      ))}
      <b>AL {areaLevel(j)}</b>
      {/* The tier's trial (SPEC2 §3.4): winning it unlocks the next tier */}
      {tier.id >= 1 && (
        <button
          title={`Face ${tier.trialBoss} at AL ${tier.base + 6}`}
          onClick={() => {
            if (game?.sim.startTrial()) close()
            else note(game?.sim.sailing || game?.sim.swimming ? 'Land first' : 'Finish this fight first')
          }}
        >
          Start trial
        </button>
      )}
    </span>
  )
}

export function Panels(props: PanelProps) {
  const p = props.panel.type
  if (p === 'dialogue') return <Dialogue {...props} />
  if (p === 'pause') return <Pause {...props} />
  if (['rest', 'sail', 'defeat', 'confirm', 'puzzle', 'shipName', 'delve', 'boon', 'tally'].includes(p))
    return <PromptPanel {...props} />
  return <PanelFrame {...props} />
}
function PanelFrame(props: PanelProps) {
  const { panel, j, close } = props,
    p = panel.type,
    [sea, setSea] = useState(false),
    below = p === 'atlas' ? props.game?.sim.delve : null,
    floor = sea ? null : below, // underground the map key shows the floor until the sea chart is asked for
    log = p === 'harbour' && panel.value === -1, // the HUD's anchor: your Seamanship page, not a pier's board
    [tag, title] = floor ? ['Floor chart', header(floor.dungeon.site)] : log ? ['Your crafts and the sea', 'Seamanship'] : headings[p],
    box = useRef<HTMLElement>(null)
  useModalFocus(box)
  return (
    <div
      className="panel-scrim"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section ref={box} tabIndex={-1} className={'panel panel-' + p} role="dialog" aria-label={title} aria-modal
        onKeyDown={(e) => {
          // Tab closes the map, so Shift+Tab is the way into its buttons: from the panel itself it goes to the last one
          if (p !== 'atlas' || e.key !== 'Tab' || !e.shiftKey || e.target !== box.current) return
          const all = box.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')
          if (all.length) e.preventDefault(), all[all.length - 1].focus()
        }}>
        <Heading tag={tag} title={title}>
          <div className="head-actions">
            {p === 'atlas' && !floor && (
              <span>
                <Compass /> {j ? j.discovered.length + ` / ${NAMED_ISLES} discovered` : `${NAMED_ISLES} islands · 4 seas`}
              </span>
            )}
            {p === 'atlas' && !below && j && <TideTier j={j} game={props.game} refresh={props.refresh} close={close} note={props.note} />}
            <Close onClick={close} />
          </div>
        </Heading>
        {log ? (
          j && <Seamanship j={j} />
        ) : p === 'harbour' ? (
          props.game && <HarbourBoard game={props.game} site={panel.value ?? 0} close={close} />
        ) : p === 'atlas' ? (
          <Atlas {...props} sea={sea} setSea={setSea} />
        ) : p === 'journal' ? (
          <Journal {...props} />
        ) : p === 'inventory' || p === 'storage' || p === 'market' ? (
          <Pack {...props} />
        ) : p === 'controls' ? (
          <Controls {...props} />
        ) : p === 'settings' ? (
          <SettingsMenu {...props} />
        ) : p === 'credits' ? (
          <Credits />
        ) : p === 'backup' ? (
          <Backup {...props} j={j} />
        ) : (
          <Codex {...props} />
        )}
        <footer className="panel-foot">
          <button aria-label="Back" onClick={close}>
            <Key>Esc</Key>Back
          </button>
          {p === 'atlas' && !floor ? (
            <span>{zoomHint(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)}</span>
          ) : p === 'settings' ? (
            <span>Tideborn · v{VERSION}</span>
          ) : null}
        </footer>
      </section>
    </div>
  )
}
