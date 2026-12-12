import { useCallback, useEffect, useRef, useState } from 'react'
import { loadAssets } from './game/assets'
import { Game } from './game/game'
import { sound } from './game/sound'
import {
  defaults,
  load,
  newJourney,
  progressKey,
  settingsKey,
  store,
  type Hud,
  type Journey,
  type Settings,
} from './game/world'
import Chart from './ui/Chart'
import GameHud from './ui/Hud'
import { ControlPanel, Loading, MainMenu, Message, SettingsPanel, Utilities, type Screen } from './ui/Menus'
import { Motes } from './ui/Ornaments'
import './ui/play.css'

export default function App() {
  const [screen, setScreen] = useState<Screen>('title')
  const [saved, setSaved] = useState(() => load<Journey | null>(progressKey, null))
  const [settings, setSettings] = useState<Settings>(() => ({ ...defaults, ...load(settingsKey, defaults) }))
  const [progress, setProgress] = useState(0)
  const [hud, setHud] = useState<Hud>()
  const game = useRef<Game | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const current = useRef<Screen>('title')
  const previous = useRef<Screen>('title')

  const navigate = useCallback((to: Screen) => {
    const from = current.current
    if (from === to) return
    if (to !== 'lost' && to !== 'victory' && from !== 'loading') sound.play('select')
    if (to === 'controls' || to === 'settings' || to === 'map') previous.current = from
    if (to === 'title' && game.current) {
      const session = game.current
      session.dispose()
      setSaved(load<Journey | null>(progressKey, session.journey))
      game.current = null
      setHud(undefined)
    }
    if (game.current) game.current.pause(to !== 'play')
    current.current = to
    setScreen(to)
  }, [])
  const back = () => navigate(previous.current)
  const change = (s: Settings) => {
    sound.configure(s)
    game.current?.change(s)
    store(settingsKey, s)
    setSettings(s)
  }
  async function start(resume: boolean) {
    if (current.current === 'loading') return
    sound.unlock()
    setProgress(0)
    navigate('loading')
    try {
      const [assets] = await Promise.all([
        loadAssets(
          (n) => setProgress(n * 0.84),
          settings.quality === 'Performance' ||
            (settings.quality === 'Auto' && navigator.hardwareConcurrency <= 2),
        ),
        new Promise((resolve) => setTimeout(resolve, 670)),
      ])
      if (!canvas.current) return
      game.current = new Game(
        canvas.current,
        assets,
        resume && saved ? structuredClone(saved) : newJourney(),
        settings,
        { hud: setHud, event: navigate },
      )
      setProgress(1)
      await new Promise((resolve) => setTimeout(resolve, 440))
      if (game.current) navigate(document.hidden ? 'pause' : 'play')
    } catch (error) {
      console.error('The game could not initialize:', error)
      navigate('error')
    }
  }

  useEffect(() => {
    sound.configure(load(settingsKey, defaults))
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.metaKey || e.ctrlKey) return
      const at = current.current
      if (e.code === 'Escape' || (e.code === 'KeyP' && ['play', 'pause'].includes(at))) {
        if (at === 'play') navigate('pause')
        else if (at === 'pause') navigate('play')
        else if (at === 'restart') navigate('title')
        else if (['map', 'settings', 'controls'].includes(at)) navigate(previous.current)
      } else if (e.code === 'KeyM') {
        if (at === 'map') navigate(previous.current)
        else if (['title', 'play', 'pause'].includes(at)) navigate('map')
      }
    }
    const visibility = () => {
      if (document.hidden && current.current === 'play') navigate('pause')
      sound.focus(document.hidden)
    }
    const begin = () => sound.unlock()
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', begin, { capture: true })
    window.addEventListener('keydown', begin, { capture: true })
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', begin, true)
      window.removeEventListener('keydown', begin, true)
      document.removeEventListener('visibilitychange', visibility)
      game.current?.dispose()
    }
  }, [navigate])

  const menu = screen === 'title' || screen === 'pause'
  const playing = screen === 'play'
  return (
    <div className={`game relative isolate h-full w-full overflow-hidden ${playing ? 'playing' : ''}`}>
      <canvas ref={canvas} className="world" aria-label="Tideborn 3D game world" />
      {!playing && (
        <div className={`backdrop ${game.current ? 'in-game' : ''}`} aria-hidden="true">
          {!game.current && <img src="/art/keyart.jpg" className="painting" draggable={false} alt="" />}
          <div className="grading" />
          {menu && <Motes />}
        </div>
      )}
      {playing && game.current && hud && (
        <GameHud hud={hud} game={game.current} settings={settings} navigate={navigate} />
      )}
      {menu && (
        <MainMenu key={screen} paused={screen === 'pause'} hasSave={!!saved} navigate={navigate} start={start} />
      )}
      {menu && <Utilities settings={settings} change={change} />}
      {screen === 'controls' && <ControlPanel back={back} />}
      {screen === 'settings' && <SettingsPanel settings={settings} change={change} back={back} />}
      {screen === 'map' && (
        <Chart
          back={back}
          journey={game.current?.journey ?? saved ?? newJourney()}
          playing={!!game.current}
          onPin={(pin) => {
            game.current?.setPin(pin)
            navigate('play')
          }}
        />
      )}
      {screen === 'loading' && <Loading progress={progress} />}
      {(screen === 'lost' || screen === 'restart' || screen === 'victory' || screen === 'error') && (
        <Message
          screen={screen}
          navigate={navigate}
          newGame={() => start(false)}
          retry={() => {
            game.current?.revive()
            navigate('play')
          }}
        />
      )}
    </div>
  )
}
