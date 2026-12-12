import { useEffect, useRef, useState } from 'react'
import { MotionConfig } from 'motion/react'
import type { Game } from './game/Game'
import { sound } from './game/sound'
import {
  defaults,
  newSave,
  preferences,
  profile,
  read,
  write,
  type GameEvent,
  type Hud,
  type Save,
  type Settings,
} from './game/state'
import { nearestTown, towns } from './game/geography'
import { Atlas } from './ui/Atlas'
import { Overlay } from './ui/Hud'
import { Instructions, Loading, Message, Options, Pause } from './ui/Panels'
import { Backdrop, Title } from './ui/Title'
import './ui/panels.css'
import './ui/hud.css'

type ScreenName =
  | 'title'
  | 'play'
  | 'loading'
  | 'pause'
  | 'confirm'
  | 'options'
  | 'help'
  | 'map'
  | 'fallen'
  | 'victory'
  | 'error'

export default function App() {
  const [screen, setScreen] = useState<ScreenName>('title')
  const [settings, setSettings] = useState<Settings>(() => ({ ...defaults, ...read(preferences, {}) }))
  const [slot, setSlot] = useState<Save | null>(() => read(profile, null))
  const [big, setBig] = useState(false)
  const [tip, setTip] = useState('')
  const [progress, setProgress] = useState(0)
  const [hud, setHud] = useState<Hud>()
  const game = useRef<Game | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const parent = useRef<ScreenName>('title')
  const pending = useRef<Save | null>(null)
  const active = game.current

  useEffect(() => {
    const changed = () => setBig(Boolean(document.fullscreenElement))
    const store = () => {
      if (game.current?.save && game.current.save.life > 0) write(profile, game.current.save)
    }
    window.addEventListener('pagehide', store)
    document.addEventListener('fullscreenchange', changed)
    return () => {
      game.current?.dispose()
      game.current = null
      sound.close()
      window.removeEventListener('pagehide', store)
      document.removeEventListener('fullscreenchange', changed)
    }
  }, [])

  useEffect(() => {
    sound.configure(settings.sound, settings.volume)
    write(preferences, settings)
    game.current?.configure(settings)
  }, [settings])

  function adjust(changes: Partial<Settings>) {
    const next = { ...settings, ...changes }
    setSettings(next)
    sound.configure(next.sound, next.volume)
    sound.start()
    sound.play('move')
  }

  function begin(load = false) {
    pending.current = load && slot ? structuredClone(slot) : newSave()
    setProgress(0)
    setScreen('loading')
  }

  function fromGame(event: GameEvent) {
    if (event === 'camera') {
      setSettings((s) => ({ ...s, camera: s.camera === 'Shoulder' ? 'First person' : 'Shoulder' }))
    } else {
      if (event === 'map') parent.current = 'play'
      setScreen(event)
    }
  }

  useEffect(() => {
    if (screen !== 'loading') return
    let cancelled = false
    async function enter() {
      try {
        const [{ Game }, { loadAssets }] = await Promise.all([import('./game/Game'), import('./game/assets')])
        const assets = await loadAssets((n) => {
          if (!cancelled) setProgress(n)
        })
        if (cancelled || !canvas.current || !pending.current) return
        const instance = new Game(canvas.current, assets, pending.current, settings, {
          hud: setHud,
          event: fromGame,
        })
        game.current = instance
        setProgress(1)
        write(profile, pending.current)
        requestAnimationFrame(() => {
          if (cancelled) return
          setScreen('play')
          instance.resume()
        })
      } catch (e) {
        console.error('The island scene failed to load.', e)
        if (!cancelled) setScreen('error')
      }
    }
    enter()
    return () => {
      cancelled = true
    }
  }, [screen])

  function resume() {
    setScreen('play')
    game.current?.resume()
  }
  function pause() {
    game.current?.pause()
    setScreen('pause')
  }
  function menu() {
    const instance = game.current
    if (instance) {
      instance.dispose()
      setSlot(instance.save.life > 0 ? structuredClone(instance.save) : read(profile, null))
    }
    setHud(undefined)
    game.current = null
    setScreen('title')
  }
  function open(page: ScreenName) {
    parent.current = screen
    if (screen === 'play') game.current?.pause()
    setScreen(page)
  }
  function back() {
    sound.play('move')
    if (screen === 'pause' || parent.current === 'play') resume()
    else setScreen(parent.current)
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.repeat || screen === 'play' || screen === 'loading') return
      if (
        (e.code === 'Escape' && ['options', 'map', 'help', 'confirm', 'pause'].includes(screen)) ||
        (e.code === 'KeyM' && screen === 'map') ||
        ((e.code === 'KeyP' || e.code === 'Tab') && screen === 'pause')
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        back()
      } else if (e.code === 'KeyM' && (screen === 'title' || screen === 'pause')) open('map')
    }
    window.addEventListener('keydown', handle, { capture: true })
    return () => window.removeEventListener('keydown', handle, { capture: true })
  })

  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setTip('Fullscreen is unavailable in this browser view.')
      window.setTimeout(() => setTip(''), 3200)
    }
  }

  const display = {
    audible: settings.sound,
    mute: () => adjust({ sound: !settings.sound, volume: settings.volume || 64 }),
    big,
    fullscreen,
  }
  const common = [
    { label: 'World Map', run: () => open('map') },
    { label: 'How to Play', run: () => open('help') },
    { label: 'Settings', run: () => open('options') },
  ]
  const start = [
    ...(slot ? [{ label: 'Continue', run: () => begin(true) }] : []),
    { label: 'New Game', run: () => (slot ? open('confirm') : begin()) },
    ...common,
  ]
  const paused = [
    { label: 'Resume', run: resume },
    ...common,
    {
      label: 'Return to Shore',
      run: () => {
        active?.returnTo(nearestTown(active.save.hero))
        resume()
      },
    },
    { label: 'Save & Exit', run: menu },
  ]

  return (
    <MotionConfig reducedMotion="user">
      <main className={`world-view ${screen === 'play' ? 'in-game' : ''}`}>
        {(active || screen === 'loading') && (
          <canvas className="game-canvas" ref={canvas} aria-label="Explore Araya in 3D" />
        )}
        {!active && <Backdrop />}
        {screen === 'title' && <Title choices={start} {...display} />}
        {screen === 'confirm' && (
          <Message
            title="Start a new game?"
            detail="This will replace your saved journey on this device."
            choices={[
              { label: 'New Game', run: () => begin() },
              { label: 'Cancel', run: back },
            ]}
          />
        )}
        {screen === 'loading' && <Loading amount={progress} />}
        {screen === 'error' && (
          <Message
            title="Unable to enter Araya"
            detail="The islands need WebGL 2 and a connection to load their textures. Check that hardware acceleration is enabled, then try again."
            choices={[{ label: 'Return to title', run: menu }]}
          />
        )}
        {screen === 'play' && active && hud && (
          <Overlay
            hud={hud}
            input={active.input}
            hints={settings.hints}
            pause={pause}
            map={() => open('map')}
          />
        )}
        {screen === 'pause' && active && <Pause save={active.save} choices={paused} {...display} />}
        {screen === 'map' && (
          <Atlas
            exit={back}
            playing={!!active}
            state={active?.save || slot}
            track={(i) => {
              active?.track(i)
              resume()
            }}
            travel={(i) => {
              active?.returnTo(i)
              resume()
            }}
          />
        )}
        {screen === 'options' && <Options settings={settings} adjust={adjust} exit={back} />}
        {screen === 'help' && <Instructions exit={back} />}
        {screen === 'fallen' && active && (
          <Message
            title="The tide recedes"
            detail="The villagers have carried you to shelter. Your progress is safe."
            choices={[
              {
                label: 'Rally at the shore',
                run: () => {
                  active.returnTo(nearestTown(active.save.hero))
                  resume()
                },
              },
              { label: 'Main menu', run: menu },
            ]}
          />
        )}
        {screen === 'victory' && (
          <Message
            title="Araya stands free"
            detail={`${towns.map((t) => t.name).join(', ')}. Three villages, one people. The last of the landing parties has retreated, and the sea is yours again.`}
            choices={[
              { label: 'Keep exploring', run: resume },
              { label: 'Save & Exit', run: menu },
            ]}
          />
        )}
        {tip && (
          <div role="status" className="toast">
            {tip}
          </div>
        )}
      </main>
    </MotionConfig>
  )
}
