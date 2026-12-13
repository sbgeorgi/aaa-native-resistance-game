import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  Compass,
  Home as HomeIcon,
  MapPin,
  Play,
  RotateCcw,
  Settings as SettingsIcon,
} from 'lucide-react'
import { items, quests, restoreJourney } from './content'
import {
  defaults,
  isFree,
  load,
  maxHp,
  newJourney,
  progressKey,
  settingsKey,
  store,
  towns,
  world,
  type EventKind,
  type Gear,
  type Hud,
  type ItemId,
  type Pin,
  type Settings,
} from './game/world'
import type { Game } from './game/game'
import { sound } from './game/sound'
import { Emblem, Footer, Header, Home, type Page } from './ui/Chrome'
import { Atlas } from './ui/Atlas'
import { Journal } from './ui/Journal'
import { Inventory } from './ui/Inventory'
import { ControlsDialog, FieldGuide, Interlude, SettingsDialog } from './ui/Dialogs'
import { WorldHud } from './ui/WorldHud'

type Modal = 'guide' | 'controls' | 'settings' | 'pause' | 'lost' | 'victory' | 'reset' | 'error' | null

export default function App() {
  const [journey] = useState(restoreJourney)
  const [settings, setSettings] = useState<Settings>(() => ({ ...defaults, ...load(settingsKey, {}) }))
  const [page, setPage] = useState<Page>('play')
  const [session, setSession] = useState<'hub' | 'loading' | 'world'>('hub')
  const [modal, setModal] = useState<Modal>(null)
  const [hud, setHud] = useState<Hud | null>(null)
  const [progress, setProgress] = useState(0)
  const [cacheFirst, setCacheFirst] = useState(false)
  const [toast, setToast] = useState('')
  const [loadError, setLoadError] = useState('')
  const [, refresh] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<Game | null>(null)
  const loadToken = useRef(0)
  const busy = useRef(false)
  const toastTimer = useRef(0)
  const running = session === 'world' && page === 'play' && !modal

  function notify(message: string) {
    setToast(message)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2900)
  }
  function save() {
    journey.savedAt = Date.now()
    if (journey.hp > 0) store(progressKey, journey)
    refresh((v) => v + 1)
  }
  function updateSettings(next: Settings) {
    setSettings(next)
    store(settingsKey, next)
    sound.configure(next)
    if (next.sound) sound.unlock()
    engine.current?.change(next)
  }
  function handleEvent(event: EventKind) {
    engine.current?.pause(true)
    if (event === 'map') setPage('map')
    else if (event === 'cache') {
      setCacheFirst(true)
      setPage('inventory')
    } else setModal(event)
  }
  async function start(quality = settings) {
    if (busy.current) return
    setModal(null)
    setPage('play')
    setToast('')
    sound.configure(quality)
    sound.unlock()
    sound.play('select')
    if (engine.current) {
      setSession('world')
      engine.current.pause(false)
      return
    }
    busy.current = true
    const token = ++loadToken.current
    setSession('loading')
    setProgress(0)
    try {
      const [{ Game: Engine }, { loadAssets }] = await Promise.all([
        import('./game/game'),
        import('./game/assets'),
      ])
      const gl = canvas.current?.getContext('webgl2', {
        powerPreference: 'high-performance',
        antialias: quality.quality === 'High' && navigator.hardwareConcurrency > 2,
        alpha: false,
      })
      if (!gl) throw new Error('WebGL 2 context unavailable')
      const gpu = gl.getExtension('WEBGL_debug_renderer_info')
      const software =
        gpu && /swiftshader|llvmpipe|software/i.test(gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL))
      const compact =
        quality.quality === 'Performance' ||
        (quality.quality === 'Auto' &&
          (!!software || matchMedia('(pointer: coarse)').matches || navigator.hardwareConcurrency <= 2))
      const assets = await loadAssets((p) => {
        if (token === loadToken.current) setProgress(p * 0.88)
      }, compact)
      if (token !== loadToken.current || !canvas.current) return
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      )
      if (token !== loadToken.current || !canvas.current) return
      engine.current = new Engine(canvas.current, assets, journey, quality, {
        hud: setHud,
        event: handleEvent,
      })
      setProgress(1)
      setSession('world')
    } catch (e) {
      if (token !== loadToken.current) return
      const error = e instanceof Error ? e.message : String(e)
      setLoadError(
        /webgl|context/i.test(error)
          ? 'The 3D world needs WebGL 2. Enable hardware acceleration in your browser and try again. Your atlas, inventory, and journal are still available.'
          : 'A world asset could not be loaded. Your journey is safe. Try again, or switch to the lighter performance preset.',
      )
      console.error('World initialization:', error)
      setSession('hub')
      setModal('error')
    } finally {
      if (token === loadToken.current) busy.current = false
    }
  }
  function cancelLoad() {
    loadToken.current++
    busy.current = false
    setSession('hub')
    setModal(null)
  }
  function navigate(p: Page) {
    if (session === 'loading') cancelLoad()
    sound.play('select')
    setCacheFirst(false)
    setPage(p)
    setToast('')
    if (p === 'play' && running) setModal('pause')
  }
  function setPin(pin: Pin | null) {
    journey.pin = pin
    engine.current?.setPin(pin)
    save()
    notify(
      pin
        ? `Waypoint set: ${towns[pin.site].name} ${pin.kind === 'shrine' ? 'sun court' : pin.kind === 'town' ? 'village' : 'pier'}`
        : 'Waypoint removed',
    )
  }
  function travel(site: number) {
    if (!journey.visited.includes(site) && !isFree(journey, site)) return
    if (engine.current) engine.current.travel(site)
    else
      Object.assign(journey, world(site, 54, 24), { home: site, aboard: -1, yaw: towns[site].angle + 0.112 })
    save()
    void start()
  }
  function inventoryAction(action: 'equip' | 'store' | 'take' | 'use', id: ItemId) {
    const name = items[id].name
    if (action === 'equip' && items[id].art < 3 && journey.pack[id]) {
      journey.gear = id as Gear
      engine.current?.equip(id as Gear)
      notify(`${name} equipped`)
    } else if (
      action === 'store' &&
      journey.pack[id] > 0 &&
      !(journey.gear === id && journey.pack[id] === 1)
    ) {
      journey.pack[id]--
      journey.cache[id]++
      notify(`${name} stored in camp cache`)
    } else if (action === 'take' && journey.cache[id] > 0) {
      journey.cache[id]--
      journey.pack[id]++
      notify(`${name} added to your pack`)
    } else if (action === 'use' && id === 'guava' && journey.pack.guava > 0 && journey.hp < maxHp(journey)) {
      journey.pack.guava--
      journey.hp = Math.min(maxHp(journey), journey.hp + 30)
      notify('Guava eaten. Vitality restored.')
    } else return
    sound.play('select')
    save()
  }
  function track(id: string) {
    const quest = quests.find((q) => q.id === id)!
    journey.tracked = id
    journey.pin = null
    engine.current?.setPin(null)
    save()
    notify(`Tracking: ${quest.name}`)
  }
  function claim(id: string) {
    const q = quests.find((q) => q.id === id)
    if (!q || journey.claimed.includes(id) || !q.objectives(journey).every((o) => o.done)) return
    journey.claimed.push(id)
    journey.pack.sunstone += q.reward
    if (journey.tracked === id)
      journey.tracked = quests.find((q) => !journey.claimed.includes(q.id))?.id ?? ''
    save()
    sound.play('clear')
    notify(`Quest complete. ${q.reward} ${q.reward === 1 ? 'sunstone' : 'sunstones'} received.`)
  }
  function reset() {
    cancelLoad()
    engine.current?.dispose()
    engine.current = null
    Object.assign(journey, newJourney())
    store(progressKey, journey)
    setHud(null)
    setPage('play')
    setModal(null)
    setSession('hub')
    notify('A new journey awaits on Yara Island')
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      notify('Fullscreen is not available in this browser window.')
    }
  }
  useEffect(() => {
    engine.current?.pause(!running)
  }, [running, session, page, modal])
  useEffect(() => {
    sound.configure(settings)
    return () => {
      loadToken.current++
      window.clearTimeout(toastTimer.current)
      engine.current?.dispose()
      engine.current = null
    }
    // The engine is created only in response to a player's start action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    const hidden = () => {
      sound.focus(document.hidden)
      if (document.hidden && running) {
        engine.current?.pause(true)
        setModal('pause')
      }
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [running])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        modal ||
        /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)
      )
        return
      if (session === 'loading') {
        if (e.key === 'Escape') cancelLoad()
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        if (page !== 'play') setPage('play')
        else if (running) setModal('pause')
        else setModal('settings')
        return
      }
      const shortcuts: Record<string, Page> = { KeyM: 'map', KeyJ: 'journal', KeyI: 'inventory' }
      if (shortcuts[e.code]) {
        e.preventDefault()
        navigate(page === shortcuts[e.code] ? 'play' : shortcuts[e.code])
        return
      }
      if (e.key === '?') {
        e.preventDefault()
        setModal('controls')
      }
      if (running && ['Digit1', 'Digit2', 'Digit3'].includes(e.code))
        inventoryAction('equip', (['bow', 'charm', 'club'] as Gear[])[+e.code.slice(-1) - 1])
      if (e.code === 'KeyP' && running) setModal('pause')
      if (
        e.key === 'Enter' &&
        session === 'hub' &&
        page === 'play' &&
        !['BUTTON', 'A'].includes((e.target as HTMLElement).tagName)
      ) {
        e.preventDefault()
        void start()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const close = () => setModal(null)
  const toCamp = () => {
    engine.current?.pause(true)
    setSession('hub')
    setPage('play')
    setModal(null)
    save()
  }
  return (
    <div className="app-shell">
      <Header
        page={page}
        onPage={navigate}
        audio={settings.sound}
        onAudio={() => updateSettings({ ...settings, sound: !settings.sound })}
        onSettings={() => setModal('settings')}
      />
      <div className="main-stage">
        <div className={`game-stage ${session !== 'hub' && page === 'play' ? 'visible' : ''}`}>
          <canvas ref={canvas} className="world-canvas" aria-label="Playable 3D island world" />
          {session === 'world' && hud && engine.current && (
            <WorldHud
              hud={hud}
              engine={engine.current}
              journey={journey}
              settings={settings}
              onPause={() => setModal('pause')}
              onMap={() => navigate('map')}
              onInventory={() => navigate('inventory')}
            />
          )}
        </div>
        {page === 'play' && session === 'hub' && (
          <Home onPlay={() => void start()} onGuide={() => setModal('guide')} resume={journey.playtime > 0} />
        )}
        {page === 'map' && <Atlas journey={journey} onPin={setPin} onTravel={travel} />}
        {page === 'journal' && <Journal journey={journey} onTrack={track} onClaim={claim} />}
        {page === 'inventory' && (
          <Inventory journey={journey} onAction={inventoryAction} openCache={cacheFirst} />
        )}
        {session === 'loading' && (
          <div className="loading-screen">
            <div className="loading-content">
              <Emblem size={58} />
              <span className="eyebrow">Voyage to the archipelago</span>
              <h2>Entering the world</h2>
              <p>
                {progress < 0.88
                  ? 'Gathering island textures and models'
                  : 'Preparing terrain, light, and ocean'}
              </p>
              <div className="loading-track">
                <i style={{ width: `${Math.max(2, progress * 100)}%` }} />
              </div>
              <span className="loading-percent">{Math.round(progress * 100)}%</span>
              <button className="quiet-button" onClick={cancelLoad}>
                Return to camp
              </button>
            </div>
          </div>
        )}
        {toast && (
          <div className="toast" role="status">
            <Check size={14} />
            {toast}
          </div>
        )}
      </div>
      <Footer
        hasSave={journey.savedAt > 0}
        running={running}
        onFull={() => void fullscreen()}
        onControls={() => setModal('controls')}
      />
      {modal === 'guide' && <FieldGuide onClose={close} />}
      {modal === 'controls' && <ControlsDialog onClose={close} />}
      {modal === 'settings' && (
        <SettingsDialog
          settings={settings}
          onChange={updateSettings}
          onClose={close}
          onReset={() => setModal('reset')}
        />
      )}
      {modal === 'pause' && (
        <Interlude
          label="Journey paused"
          title="A moment ashore"
          description={`Your journey is saved. Return to ${towns[journey.home].name} when you are ready.`}
          onClose={close}
        >
          <button className="gold-button" onClick={close}>
            <Play size={15} fill="currentColor" />
            Resume journey
          </button>
          <button
            className="outline-button"
            onClick={() => {
              setPage('map')
              close()
            }}
          >
            <Compass size={16} />
            World map
          </button>
          <button className="outline-button" onClick={() => setModal('settings')}>
            <SettingsIcon size={15} />
            Settings
          </button>
          <button className="quiet-button" onClick={toCamp}>
            <HomeIcon size={14} />
            Return to camp
          </button>
        </Interlude>
      )}
      {modal === 'lost' && (
        <Interlude
          label="The resistance endures"
          title="Return to shore"
          description="Your allies carry you back to the village. Your discoveries and campaign progress are safe."
          onClose={close}
          lock
        >
          <button
            className="gold-button"
            onClick={() => {
              engine.current?.revive()
              close()
            }}
          >
            <RotateCcw size={15} />
            Rejoin the islands
          </button>
        </Interlude>
      )}
      {modal === 'victory' && (
        <Interlude
          label="Campaign complete"
          title="The free islands"
          description="Six villages stand together. The expedition has withdrawn, and the open waters are yours to explore."
          onClose={close}
        >
          <button className="gold-button" onClick={close}>
            Continue exploring
            <ArrowRight size={15} />
          </button>
        </Interlude>
      )}
      {modal === 'reset' && (
        <Interlude
          label="New campaign"
          title="Begin again?"
          description="This replaces the journey saved in this browser, including your quests, discoveries, and camp cache. Your settings will be kept."
          onClose={() => setModal('settings')}
        >
          <button className="gold-button" onClick={reset}>
            <RotateCcw size={15} />
            Start new journey
          </button>
          <button className="outline-button" onClick={() => setModal('settings')}>
            Keep my journey
          </button>
        </Interlude>
      )}
      {modal === 'error' && (
        <Interlude
          label="Renderer unavailable"
          title="The world awaits"
          description={loadError}
          onClose={close}
        >
          <button
            className="gold-button"
            onClick={() => {
              const next = { ...settings, quality: 'Performance' as const }
              updateSettings(next)
              void start(next)
            }}
          >
            Retry in performance mode
          </button>
          <button
            className="outline-button"
            onClick={() => {
              setPage('map')
              close()
            }}
          >
            <MapPin size={14} />
            Explore the atlas
          </button>
        </Interlude>
      )}
    </div>
  )
}
