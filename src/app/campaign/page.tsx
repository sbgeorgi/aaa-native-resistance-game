'use client'
import { useEffect, useRef, useState } from 'react'
import { Front, type MenuCommand } from '@/ui/Title'
import { Sun } from '@/ui/Ornaments'
import { readSlot, save, fresh, expedition, validSettings, settingsKey, type Journey } from '@/game/journey'
import { defaults, type Settings } from '@/game/catalog'
import { sound } from '@/game/sound'
import type { Engine, Frame } from '@/game/engine'
import type { Overlay } from '@/game/simulation'
import { campaign, chapters } from '@/game/missions'
import { islands } from '@/game/world'
import { Hud } from '@/ui/Hud'
import { Panels } from '@/ui/Panels'
import './campaign-theme.css'
import './play.css'
import './panels.css'

export default function CampaignPage() {
  return <div className="campaign-theme"><Campaign /></div>
}

function Campaign() {
  const [slot, setSlot] = useState<Journey | null>(null),
    [options, setOptions] = useState<Settings>(defaults)
  const [playing, setPlaying] = useState<Journey | null>(null),
    [game, setGame] = useState<Engine | null>(null)
  const [modal, setModal] = useState<Overlay[]>([]),
    [progress, setProgress] = useState(0),
    [error, setError] = useState(''),
    [slotError, setSlotError] = useState('')
  const [frame, setFrame] = useState<Frame>({ labels: [], fps: 0 }),
    [notice, setNotice] = useState(''),
    [fs, setFs] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null),
    app = useRef<HTMLElement>(null),
    timeout = useRef(0)
  const [repaint, bump] = useState(0)
  const current = modal.at(-1)
  function note(message: string) {
    setNotice(message)
    clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => setNotice(''), 3400)
  }
  function configure(o: Settings) {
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
  useEffect(() => {
    let config = defaults
    try {
      const o = JSON.parse(localStorage.getItem(settingsKey) || 'null')
      if (validSettings(o)) config = o
    } catch {}
    sound.configure(config)
    let active = true
    queueMicrotask(() => {
      if (!active) return
      const { journey, error: e } = readSlot(config)
      setOptions(config)
      setSlot(journey)
      setSlotError(e)
    })
    const sync = () => setFs(!!document.fullscreenElement),
      unlock = () => sound.unlock(),
      focus = () => sound.focus(document.hidden)
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('pointerdown', unlock)
    document.addEventListener('keydown', unlock)
    document.addEventListener('visibilitychange', focus)
    return () => {
      active = false
      clearTimeout(timeout.current)
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('pointerdown', unlock)
      document.removeEventListener('keydown', unlock)
      document.removeEventListener('visibilitychange', focus)
    }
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
        if (!playing.roam) {
          save(playing)
          setSlot(playing)
        }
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
    if (game && saveGame && !game.sim.j.roam) {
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
  function start(j: Journey) {
    sound.unlock()
    sound.play('select')
    setSlotError('')
    setModal([])
    setProgress(0.012)
    setError('')
    setPlaying({ ...structuredClone(j), settings: options })
  }
  function recover(j: Journey) {
    title(false)
    save(j)
    setSlot(j)
    configure(j.settings)
    setSlotError('')
    note('Journey restored. Choose Continue to play.')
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
      if (e.defaultPrevented || e.repeat || (e.key === 'Tab' && e.shiftKey)) return
      if (
        (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) &&
        e.key !== 'Escape'
      )
        return
      if (['dialogue', 'defeat'].includes(current.type)) return
      const hotkeys: Record<string, string> = {
        journal: options.binds.journal,
        inventory: options.binds.inventory,
        atlas: options.binds.atlas,
        pause: options.binds.pause,
      }
      if (e.key === 'Escape' || e.key === 'Backspace' || e.key.toLowerCase() === hotkeys[current.type]) {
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
        <div inert={!!current}>
          <Front
            active={!current}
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
          <canvas className="world" ref={canvas} aria-label="Sovereign Isles · 3D world" />
          {game && !current && !error && <Hud engine={game} frame={frame} coached={() => configure({ ...options, coached: true })} />}
          {(!game || error) && (
            <div
              className="loading"
              style={{
                backgroundImage: `linear-gradient(0deg,#031415fc 0%,#051213cc 22%,#03141411 86%),url(${islands[mission?.site ?? playing.home].image})`,
              }}
            >
              <div className="load-copy">
                <Sun />
                <div className="eyebrow">{error ? 'Voyage interrupted' : 'Tideborn · Sovereign Isles'}</div>
                <h1>{error ? 'The tide waits' : playing.roam ? 'Free roam' : chapters[mission?.act ?? 5]}</h1>
                <p>
                  {error ||
                    (playing.roam
                      ? 'All abilities are available. This expedition will not change your story save.'
                      : playing.mission === 0
                        ? 'Twelve years ago, the sea took Araya. Not a single hurricane has reached the islands since.'
                        : 'The tide remembers what people forget.')}
                </p>
                {error ? (
                  <button className="primary" onClick={() => title(false)}>
                    Return to title
                  </button>
                ) : (
                  <>
                    <div className="load-track">
                      <i style={{ width: `${progress * 100}%` }} />
                    </div>
                    <small>Charting the isles · {Math.round(100 * progress)}%</small>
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
          explore={(id, cave) => start(expedition(options, id, cave))}
          version={repaint}
        />
      )}
      {notice && (
        <div className="banner-toast" role="status">
          {notice}
        </div>
      )}
    </main>
  )
}
