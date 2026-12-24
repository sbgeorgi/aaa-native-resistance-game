'use client'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Front, type MenuCommand } from '@/ui/Title'
import { Sun } from '@/ui/Ornaments'
import { readSlot, save, fresh, upgradeSettings, validSettings, settingsKey, type Journey } from '@/game/journey'
import { controlFor } from '@/game/input'
import { defaults, type Settings } from '@/game/catalog'
import { firstRunMotion, loadStage } from '@/game/ui-rules'
import { sound } from '@/game/sound'
import type { Engine, Frame } from '@/game/engine'
import type { Overlay } from '@/game/simulation'
import { campaign, chapters } from '@/game/missions'
import { islands } from '@/game/world'
import { Hud } from '@/ui/Hud'
import { sawGear } from '@/ui/hud/view'
import { Panels } from '@/ui/Panels'
import { ScreenChoice, TurnCue } from '@/ui/PhoneScreen'
import { PORTRAIT, isPhone, phoneScreen, releasePhone, turnPhone, type ScreenMode } from '@/game/phone-screen'
import './campaign-theme.css'
import './play.css'
import './panels.css'
import './skin.css'
import './skin-hud.css'
import './skin-char.css'
import './skin-forge.css'
import './skin-panels.css'
import './skin-title.css'
import './skin-relics.css'
import './skin-fx.css'

export default function CampaignPage() {
  return <div className="campaign-theme"><Campaign /></div>
}

function watchPortrait(change: () => void) {
  const query = matchMedia(PORTRAIT)
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}

function Campaign() {
  const [slot, setSlot] = useState<Journey | null>(null),
    [options, setOptions] = useState<Settings>(defaults)
  const [playing, setPlaying] = useState<Journey | null>(null),
    [game, setGame] = useState<Engine | null>(null)
  const [modal, setModal] = useState<Overlay[]>([]),
    [progress, setProgress] = useState(0),
    [error, setError] = useState(''),
    [slotError, setSlotError] = useState(''),
    [tries, setTries] = useState(0) // a retry gets a fresh canvas: a lost WebGL context stays lost on the old one
  const [frame, setFrame] = useState<Frame>({ labels: [], fps: 0 }),
    [notice, setNotice] = useState(''),
    [fs, setFs] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null),
    app = useRef<HTMLElement>(null),
    timeout = useRef(0)
  const [repaint, bump] = useState(0)
  const current = modal.at(-1)
  // the first-start choice waits here with the journey it is about to start
  const [ask, setAsk] = useState<{ j: Journey; settings: Settings } | null>(null)
  const portrait = useSyncExternalStore(watchPortrait, () => matchMedia(PORTRAIT).matches, () => false)
  const held = useRef(false) // the turn cue paused the game, so turning the phone resumes it
  const { cue } = phoneScreen({ phone: !!game && isPhone(), mode: options.screen, portrait, playing: !!game && !error })
  useEffect(() => {
    if (!game) {
      held.current = false
      return
    }
    const now = phoneScreen({ phone: isPhone(), mode: options.screen, portrait, playing: !error, paused: game.sim.paused, held: held.current, dialog: modal.length > 0 })
    if (now.pause) {
      game.hold()
      held.current = true
    } else if (!now.cue) {
      held.current = false
      if (now.resume) game.resume()
    }
  }, [game, error, options.screen, portrait, modal.length])
  // closing the bag clears its new-gear count
  const bagOpen = current?.type === 'inventory'
  useEffect(() => {
    if (bagOpen && game) return () => sawGear(game.sim.j)
  }, [bagOpen, game])
  function note(message: string) {
    setNotice(message)
    clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => setNotice(''), 3400)
  }
  function configure(o: Settings) {
    if (playing && o.screen !== options.screen) {
      if (o.screen === 'upright') releasePhone()
      else if (isPhone()) turnPhone(app.current) // every change comes from a tap
    }
    setOptions({ ...o })
    sound.configure(o)
    game?.sim.configure(o)
    try {
      localStorage.setItem(settingsKey, JSON.stringify(o))
    } catch {}
  }
  function full() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => note('Use your browser’s fullscreen control.'))
      return
    }
    if (!app.current?.requestFullscreen) {
      note('Use your browser’s fullscreen control.')
      return
    }
    app.current.requestFullscreen().catch(() => note('Fullscreen is unavailable in this browser window.'))
  }
  // before anything can be clicked: a click that beat this started (or overwrote) a journey with the default settings
  useLayoutEffect(() => {
    let config = defaults
    try {
      const raw = localStorage.getItem(settingsKey)
      // First run only: follow the OS reduced-motion preference for the camera
      if (raw === null && typeof matchMedia === 'function')
        config = { ...defaults, motion: firstRunMotion(matchMedia('(prefers-reduced-motion: reduce)').matches) }
      const o = upgradeSettings(JSON.parse(raw || 'null'))
      if (validSettings(o)) config = o
    } catch {}
    sound.configure(config)
    const { journey, error: e } = readSlot(config)
    setOptions(config)
    setSlot(journey)
    setSlotError(e)
    const sync = () => setFs(!!document.fullscreenElement),
      unlock = () => sound.unlock(),
      focus = () => sound.focus(document.hidden)
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('pointerdown', unlock)
    document.addEventListener('keydown', unlock)
    document.addEventListener('visibilitychange', focus)
    return () => {
      clearTimeout(timeout.current)
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('pointerdown', unlock)
      document.removeEventListener('keydown', unlock)
      document.removeEventListener('visibilitychange', focus)
    }
  }, [])
  // Fetch, parse and decode while the title screen is read. On touch only after the first tap: who only looks pays nothing
  useEffect(() => {
    const load = () => {
      void import('@/game/engine').catch(() => {})
      void Promise.all([import('@/game/assets'), import('@/game/compact'), import('@/game/grid-load')])
        .then(([a, c, g]) => { void g.loadGrids(); return a.loadAssets(() => {}, c.isCompactDevice()) })
        .catch(() => {})
    }
    if (matchMedia('(pointer: coarse)').matches) {
      addEventListener('pointerdown', load, { once: true })
      return () => removeEventListener('pointerdown', load)
    }
    const id = setTimeout(load, 300)
    return () => clearTimeout(id)
  }, [])
  useEffect(() => {
    if (!playing || !canvas.current) return
    const stop = new AbortController()
    let engine: Engine | undefined
    async function load() {
      try {
        const runtime = await import('@/game/engine')
        if (stop.signal.aborted || !canvas.current || !playing) return
        engine = await runtime.Engine.make(
          canvas.current,
          playing,
          {
            open: (p) => setModal([p]),
            progress: (n) => setProgress(n),
            frame: setFrame,
            lost: () => setError('The graphics context was lost. Your journey was saved.'),
          },
          stop.signal,
        )
        if (!engine || stop.signal.aborted) return
        setGame(engine)
        engine.resume()
        save(playing)
        setSlot(playing)
      } catch (e) {
        console.error(e)
        if (!stop.signal.aborted)
          setError(
            'The world needs WebGL 2 and hardware acceleration. Check your graphics settings and try again.',
          )
      }
    }
    void load()
    return () => {
      stop.abort()
      engine?.dispose()
    }
  }, [playing])
  function refresh() {
    bump((n) => n + 1)
    game?.sim.persist()
  }
  function open(p: Overlay) {
    sound.play('select')
    setModal((list) => [...list, p])
  }
  function back() {
    if (modal.length > 1) setModal((list) => list.slice(0, -1))
    else {
      setModal([])
      if (game) {
        game.sim.store()
        game.resume()
      }
    }
  }
  function finish(answer?: string) {
    const callback = current?.finish
    setModal([])
    if (game) game.resume()
    callback?.(answer)
    refresh()
  }
  function title(saveGame = true) {
    if (game && saveGame) {
      game.sim.store()
      setSlot(game.sim.j)
    }
    setModal([])
    setError('')
    setProgress(0)
    setPlaying(null)
    setGame(null)
    sound.situation(false)
    setFrame({ labels: [], fps: 0 })
  }
  // before play: a phone never asked gets the choice first, a turned one goes full screen on this tap
  function waitsForPhone(j: Journey, settings: Settings) {
    const phone = phoneScreen({ phone: isPhone(), mode: settings.screen, portrait, playing: false })
    if (phone.ask) {
      setModal([])
      setAsk({ j, settings })
    } else if (phone.lock) turnPhone(app.current)
    return phone.ask
  }
  function start(j: Journey, settings = options) {
    if (waitsForPhone(j, settings)) return
    sound.unlock()
    sound.play('select')
    setSlotError('')
    setModal([])
    setProgress(0.012)
    setError('')
    setTries((n) => n + 1)
    setGame(null) // a retry after a lost context must not show the disposed engine's HUD instead of the loading screen
    setPlaying({ ...structuredClone(j), settings })
  }
  function recover(j: Journey) {
    title(false)
    save(j)
    setSlot(j)
    configure({ ...j.settings, screen: options.screen }) // how this phone is held stays with this phone
    setSlotError('')
    note('Journey restored. Choose Continue to play.')
  }
  function choose(screen: ScreenMode) {
    if (!ask) return
    const settings = { ...ask.settings, screen }
    configure(settings)
    setAsk(null)
    start(ask.j, settings)
  }
  function action(command: MenuCommand) {
    if (command === 'continue' && slot) start(slot)
    else if (command === 'new') {
      if (slot || slotError)
        open({
          type: 'confirm',
          title: 'Begin a new journey?',
          lines: [
            slot
              ? 'Starting over replaces your current autosave. You can first export it from Settings.'
              : 'Your unreadable save has been set aside. Begin a new journey?',
          ],
          finish: () => start(fresh(options)),
        })
      else start(fresh(options))
    } else if (command !== 'continue') open({ type: command })
  }
  useEffect(() => {
    if (!current) return
    const keys = (e: KeyboardEvent) => {
      if (cue || e.defaultPrevented || e.repeat || (e.key === 'Tab' && (e.shiftKey || !playing))) return
      if (
        (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) &&
        e.key !== 'Escape'
      )
        return
      if (['dialogue', 'defeat'].includes(current.type)) return
      // The key that opened a panel closes it
      if (e.key === 'Escape' || e.key === 'Backspace' || controlFor(e.key.toLowerCase(), e.code, options.binds) === current.type) {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const mission = playing ? campaign[playing.mission] : undefined
  return (
    <main ref={app} className={'shell' + (options.largeText ? ' large-text' : '')}>
      {!playing ? (
        <div inert={!!current || !!ask}>
          <Front
            active={!current && !ask}
            saveError={slotError}
            hasJourney={!!slot}
            savedAt={slot?.savedAt}
            action={action}
            volume={options.volume}
            soundOn={options.sound}
            full={full}
            fullscreen={fs}
            toggle={() => {
              const soundOn = !options.sound || !options.volume
              configure({ ...options, sound: soundOn, volume: options.volume || 45 })
              if (soundOn) {
                sound.unlock()
                sound.play('bell')
              }
            }}
          />
        </div>
      ) : (
        <>
          <canvas key={tries} className="world" ref={canvas} aria-label="Sovereign Isles · 3D world" />
          {game && !current && !error && <Hud
              engine={game}
              frame={frame}
              coached={() => configure({ ...options, coached: true })}
              seen={(id) => configure({ ...options, tips: [...(options.tips ?? []), id] })}
            />}
          {(!game || error) && (
            <div
              inert={!!current}
              className="loading"
              style={{
                backgroundImage: `linear-gradient(0deg,#031415fc 0%,#051213cc 22%,#03141411 86%),url(${islands[mission?.site ?? playing.home].image})`,
              }}
            >
              <div className="load-copy">
                <Sun />
                <div className="eyebrow">{error ? 'Voyage interrupted' : 'Tideborn · Sovereign Isles'}</div>
                <h1>{error ? 'The tide waits' : chapters[mission?.act ?? 5]}</h1>
                <p>
                  {error ||
                    (playing.mission === 0
                      ? 'Twelve years ago, the sea took Araya. Not a single hurricane has reached the islands since.'
                      : 'The tide remembers what people forget.')}
                </p>
                {error ? (
                  <div className="load-actions">
                    <button className="primary" onClick={() => start(playing)}>
                      Try again
                    </button>
                    {options.quality !== 'Performance' && (
                      <button
                        className="secondary"
                        onClick={() => {
                          const o = { ...options, quality: 'Performance' }
                          configure(o)
                          start(playing, o)
                        }}
                      >
                        Lower visual quality and retry
                      </button>
                    )}
                    <button className="subtle-link" onClick={() => title(false)}>
                      Return to title
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="load-track">
                      <i style={{ width: `${progress * 100}%` }} />
                    </div>
                    <small>{loadStage(progress)} · {Math.round(100 * progress)}%</small>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {current && (
        <Panels
          key={modal.length + '-' + current.type}
          panel={current}
          game={game}
          j={playing || slot}
          options={options}
          configure={configure}
          open={open}
          close={back}
          finish={finish}
          home={title}
          refresh={refresh}
          recover={recover}
          fullscreen={full}
          fs={fs}
          note={note}
          version={repaint}
        />
      )}
      {ask && <ScreenChoice pick={choose} />}
      {cue && <TurnCue still={!options.motion} turn={document.fullscreenEnabled ? () => turnPhone(app.current) : undefined} upright={() => configure({ ...options, screen: 'upright' })} />}
      {notice && (
        <div className="banner-toast" role="status">
          {notice}
        </div>
      )}
    </main>
  )
}
