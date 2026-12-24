'use client'

import Link from 'next/link'
import { plain, WaterHud } from '@/ui/water/WaterHud'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronRight, Compass, Flag, Maximize, Pause, Play, RotateCcw, Volume2, VolumeX, Wind } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { bindings, getScenario, getTrial, type LabQuality, type ScenarioId } from '@/lib/trials'
import { readMuted, recordBest, writeMuted } from '@/lib/trial-results'
import { FLOW } from '@/game/combat-flow'
import { ResultCard, type Card } from './ResultCard'
import type { Engine, Frame } from '@/game/engine'
type RuntimeSurface = Pick<Engine, 'sim' | 'pause' | 'resume' | 'dispose'>
import type { Simulation, Overlay } from '@/game/simulation'
import type { Control } from '@/game/input'
import type { FieldMetrics } from '@/game/field'
import { maxHp, maxSpirit, maxStamina } from '@/game/journey'
import { vessels, type Settings } from '@/game/catalog'
import { tellText } from '@/ui/hud/tell'
import { clamp, dist } from '@/game/world'
import { ZoneStar } from '@/ui/ZoneStar'
import { CombatText } from '@/ui/hud/CombatText'
import { VERSION } from '@/game/version'

const blank = { labels: [], fps: 0 } as Frame
const toDegrees = (number: number) => number * 180 / Math.PI
const bearing = (r: number) => `${String(Math.round((toDegrees(r) + 360) % 360) % 360).padStart(3, '0')}°`
const gameTips: Record<ScenarioId, string> = {
  sail: 'Follow the gold channel marks. Steer across the wind and match the trim gauge.', broadside: 'Keep the rival to either side of your ship; fire when it enters that bank’s arc.',
  fishing: 'Let the vessel slow, then press F. Wait for the bite and reel in short bursts.', duel: 'Watch the attack tell. Parry normal strikes at the last moment; dodge heavy strikes.',
  gauntlet: 'Keep threats in front of you. Use range and recover stamina between attacks.', swim: 'Press G and swim through the submerged marks, then press G again to surface.',
  glide: 'Hold Space during descent. Move and steer for at least three seconds in the air.', magic: 'Cast three different gifts. Press F, Q, and T to try tide, sun, and spirit vision.',
  wilds: 'Walk toward the survey marks and look for native canopy and understory plants.', falls: 'Follow the watercourse from the lower pool to the falls overlook.',
  volcano: 'Hike from the basalt shelf to the caldera rim. Keep clear of the steep gullies.',
  pack: 'Kill the perrero first: while he lives his alanos bite faster. Guard low against the dogs.', muster: 'Silence the drummer, then rush the crossbow and espingarda while they reload.',
  sounder: 'Sidestep a hog’s charge late and it skids, stunned. Dodge the tusker’s heavy charge.', tierra: 'Ignore the feint; parry or dodge as the jaguar lands. A jump will not clear its pounce.',
  shore: 'The crocodile wakes at 6 m. Step aside from its snap, then strike its flank.',
}

type Readout = {
  region: string; notice: string; objective: string; distance: number | null; done: boolean; battle: boolean; pace: number; sail: boolean;
  hp: number; stamina: number; spirit: number; breath: number; water: boolean; glide: boolean;
  wind: number; relative: number; heading: number; trim: number; desired: number; angle: number; port: number; starboard: number; hull: number;
  hook: { phase: string; tension: number; progress: number } | null; elapsed: number; scenePrompt: string;
  foes: string; callout: string; danger: boolean;
}
function read(s: Simulation): Readout {
  const boat = s.sailing, field = s.field, prospect = field?.goal, line = s.marine.hook, j = s.j, c = s.combat
  const fight = field?.joined && !field.done ? field : null, broken = !!fight && c.guardBreakUntil > s.time
  // one call at a time, in the notice's own place, the most urgent first
  const callout = !fight ? '' : broken ? 'Guard broken · recover stamina'
    : fight.nextWaveAt > s.time ? `Wave 2 in ${Math.ceil(fight.nextWaveAt - s.time)}` : boat ? ''
    : c.counter > 0 ? 'Counter open · strike now' : c.charge >= FLOW.charge ? 'Heavy ready · let go' : c.charge > .12 ? 'Charging…' : ''
  return {
    callout, danger: broken,
    foes: fight ? `${fight.mode === 'gauntlet' ? `Wave ${fight.wave} / 2 · ` : ''}${fight.remaining} ${fight.remaining === 1 ? 'foe' : 'foes'} left` : '',
    region: s.landName, notice: s.notice.time > 0 ? plain(s, s.notice.title) : '', objective: prospect?.label ?? '', distance: prospect ? Math.round(dist(j, prospect)) : null,
    done: !!field?.done, battle: s.inBattle, pace: boat ? Math.abs(s.sailSpeed) : s.speed, sail: boat, hp: clamp(j.hp / maxHp(j)), stamina: clamp(j.stamina / maxStamina(j)), spirit: clamp(j.spirit / maxSpirit(j)), breath: clamp(s.breath / s.maxBreath), water: s.swimming, glide: s.glide,
    wind: s.marine.wind.strength, relative: s.marine.wind.relative, heading: s.boatYaw, trim: s.marine.trim, desired: s.marine.wind.desired, angle: s.marine.wind.relative, port: s.water.guns.reload[0], starboard: s.water.guns.reload[1], hull: boat ? clamp(j.hull / (vessels[j.aboard].hull + 100 * j.ship.tiers[0])) : 0,
    hook: line ? { phase: line.phase, tension: line.tension, progress: line.progress } : null,
    elapsed: Math.round(field?.elapsed ?? 0), scenePrompt: s.prompt && s.prompt.key !== 'F' ? `${s.prompt.key} · ${s.prompt.label}` : '',
  }
}

function Meter({ title, value, tone, caption }: { title: string; value: number; tone: 'gold' | 'teal' | 'blue' | 'red'; caption?: string }) {
  return <div className="lab-meter" role="meter" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}><div><span>{title}</span><b>{caption ?? `${Math.round(value * 100)}%`}</b></div><i><span className={`meter-${tone}`} style={{ width: `${clamp(value) * 100}%` }} /></i></div>
}

function Action({ engine, control, children, label, aim }: { engine: RuntimeSurface | null; control: Control; children: ReactNode; label: string; aim?: boolean }) {
  const origin = useRef({ x: 0, y: 0 })
  return <button className="lab-touch-key" type="button" aria-label={label}
    onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); origin.current = { x: event.clientX, y: event.clientY }; engine?.sim.input.down(control) }}
    onPointerMove={(event) => { if (aim && event.currentTarget.hasPointerCapture(event.pointerId)) engine?.sim.input.thumb(event.clientX - origin.current.x, event.clientY - origin.current.y) }}
    onLostPointerCapture={() => engine?.sim.input.up(control)} onPointerCancel={() => engine?.sim.input.up(control)}
    onClick={(event) => { if (event.detail === 0) { engine?.sim.input.down(control); setTimeout(() => engine?.sim.input.up(control), 150) } }}>{children}</button>
}

export function GamePlay({ mode, quality, difficulty = 'Normal', chart: initialChart = false }: { mode: ScenarioId; quality: LabQuality; difficulty?: Settings['difficulty']; chart?: boolean }) {
  const trial = getTrial(mode), scenario = getScenario(mode)
  const canvas = useRef<HTMLCanvasElement>(null), gameRoot = useRef<HTMLElement>(null), player = useRef<RuntimeSurface | null>(null)
  const [round, restart] = useState(0)
  const [progress, setProgress] = useState(0)
  const [engine, setEngine] = useState<RuntimeSurface | null>(null)
  const [error, setError] = useState('')
  const [panel, setPanel] = useState<Overlay | null>(null)
  const [frame, setFrame] = useState<Frame>(blank)
  const [readout, setReadout] = useState<Readout | null>(null)
  const [sound, setSound] = useState(true)
  const [report, setReport] = useState<'idle' | 'sending' | 'saved' | 'error'>('idle')
  const [pop, setPop] = useState('')
  const [chart, setChart] = useState(initialChart)
  const [card, setCard] = useState<Card | null>(null)
  const [reportSummary, setReportSummary] = useState<FieldMetrics | null>(null)
  const reportControl = useRef<AbortController | null>(null)

  useEffect(() => {
    const stop = new AbortController()
    let current: RuntimeSurface | undefined
    void (async () => {
      try {
        const [{ Engine: Runtime }, { fieldJourney }, { sound: audio }] = await Promise.all([chart ? import('@/game/chart-engine') : import('@/game/engine'), import('@/game/field'), import('@/game/sound')])
        if (!canvas.current || stop.signal.aborted) return
        const j = fieldJourney(mode, quality, difficulty)
        const muted = readMuted()
        j.settings.sound = !muted
        setSound(!muted)
        audio.configure(j.settings)
        const unlock = () => audio.unlock()
        window.addEventListener('pointerdown', unlock, { signal: stop.signal })
        window.addEventListener('keydown', unlock, { signal: stop.signal })
        // The chart renderer and the 3D renderer expose the same simulation surface.
        const active = await Runtime.make(canvas.current, j, {
          open: (overlay) => {
            if (stop.signal.aborted) return
            const sim = current?.sim, field = sim?.field, won = overlay.type === 'result'
            if (sim && field?.joined && (won || (overlay.type === 'defeat' && !field.done))) {
              const run = field.result(sim, won)
              setCard({ ...run, ...recordBest(mode, difficulty, run) })
            }
            setPanel(overlay)
          },
          progress: (n) => { if (!stop.signal.aborted) setProgress(n) },
          frame: (drawn) => { if (!stop.signal.aborted) { setFrame(drawn); if (current) setReadout(read(current.sim)) } },
          lost: () => { if (!stop.signal.aborted) setError('The graphics context was lost. Restart to resume the trial.') },
        }, stop.signal, mode)
        current = active
        if (!current || stop.signal.aborted) { current?.dispose(); return }
        player.current = current
        setEngine(current); setReadout(read(current.sim)); current.resume()
      } catch (cause) {
        if (!stop.signal.aborted) { console.error(cause); setError(chart ? 'The chart could not be loaded. Try restarting.' : 'A WebGL 2 renderer could not be started on this device. You can try restarting or play on the tactical chart.') }
      }
    })()
    return () => { stop.abort(); reportControl.current?.abort(); current?.dispose(); if (player.current === current) player.current = null }
  }, [mode, quality, difficulty, round, chart])

  const resume = () => { setPanel(null); setCard(null); player.current?.resume() }
  useEffect(() => {
    if (!panel || panel.type === 'defeat') return
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setPanel(null); setCard(null); player.current?.resume() } }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [panel])

  function reset(nextChart = chart) {
    reportControl.current?.abort(); player.current?.dispose(); player.current = null
    setEngine(null); setPanel(null); setFrame(blank); setReadout(null); setProgress(0); setError(''); setReport('idle'); setReportSummary(null); setPop(''); setCard(null); setChart(nextChart); restart((value) => value + 1)
  }
  function toggleAudio() {
    const current = player.current
    if (!current) return
    const value = !sound
    setSound(value)
    writeMuted(!value)
    const config = { ...current.sim.settings, sound: value }
    current.sim.configure(config)
    void import('@/game/sound').then(({ sound: audio }) => audio.configure(config))
  }
  async function fullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else if (gameRoot.current?.requestFullscreen) await gameRoot.current.requestFullscreen(); else throw new Error() }
    catch { setPop('Fullscreen is unavailable in this browser.') }
  }
  async function saveRun() {
    const metrics = player.current?.sim.field?.metrics()
    if (!metrics || report === 'sending' || report === 'saved') return
    setReport('sending')
    const abort = new AbortController(); reportControl.current = abort
    try {
      const res = await fetch('/api/playtests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, metrics }), signal: abort.signal })
      if (!res.ok) throw new Error('Report not saved')
      if (!abort.signal.aborted) { setReportSummary(metrics); setReport('saved') }
    } catch { if (!abort.signal.aborted) setReport('error') }
  }
  const ready = Boolean(engine && !error)
  const r = readout
  const forward = trial.id === 'sailing'
  // while a card or panel is up, nothing behind it takes the keyboard
  const covered = ready && !!panel && (!!card || panel.type !== 'result')
  return <main ref={gameRoot} className="lab-play" aria-label={`${scenario.name} live playtest`}>
    <div style={{ display: 'contents' }} inert={covered}>
    <canvas key={`${round}:${chart}`} ref={canvas} aria-label={chart ? 'Playable tactical chart' : 'Playable 3D world'} className="lab-game-canvas" />
    <div className="lab-game-top">
      <Link href="/lab#systems" className="lab-game-back" aria-label="Return to playtests"><ArrowLeft size={17} /><span>Playtest Lab</span></Link>
      <div className="lab-game-title"><span>{chart ? 'TACTICAL CHART' : `FIELD TEST ${trial.number}`}</span><strong>{scenario.name}</strong></div>
      <div className="lab-game-actions">
        <button type="button" className="lab-icon" title={sound ? 'Mute' : 'Unmute'} aria-label={sound ? 'Mute' : 'Unmute'} onClick={toggleAudio} disabled={!ready}>{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
        <button type="button" className="lab-icon" title="Fullscreen" aria-label="Toggle fullscreen" onClick={fullscreen}><Maximize size={16} /></button>
        <button type="button" className="lab-icon" title="Pause" aria-label="Pause game" onClick={() => player.current?.pause('pause')} disabled={!ready || !!panel}><Pause size={17} /></button>
      </div>
    </div>
    {ready && !chart && engine && 'project' in engine && <CombatText engine={engine as Engine} />}
    {ready && !chart && engine?.sim.inBattle && !engine.sim.sailing && <ZoneStar c={engine.sim.combat} />}
    {ready && !chart && engine && <WaterHud sim={engine.sim} />}
    {pop && <button className="lab-game-toast" onClick={() => setPop('')}>{pop} · Dismiss</button>}
    {ready && r && <>
      {!engine?.sim.water.busy && <aside className="lab-objective">
        <span className="lab-eyebrow"><i />{r.done ? 'OBJECTIVE COMPLETE' : 'FIELD OBJECTIVE'}</span>
        <strong>{r.done ? 'Trial complete' : r.objective || scenario.name}{r.distance !== null && !r.done && <b>{r.distance} m</b>}</strong>
        {r.foes && <em className="lab-foes">{r.foes}</em>}
        <p>{r.done ? 'Keep exploring or record this run from the pause menu.' : gameTips[mode]}</p>
        {r.done && <button className="lab-text-link" type="button" onClick={() => player.current?.pause('pause')}><Flag size={13} /> Field Report</button>}
      </aside>}
      <div className="lab-world-markers" aria-hidden="true">
        {frame.marker?.visible && <div className="lab-waypoint" style={{ left: `${frame.marker.x * 100}%`, top: `${frame.marker.y * 100}%` }}><i /><span>{r.distance !== null ? `${r.distance} m` : 'Waypoint'}</span></div>}
        {frame.labels.filter((n) => !(n.boat && r.sail)).map((n, i) => <div key={`${n.name}-${i}`} className={`lab-enemy ${n.warning ? n.heavy ? 'heavy' : 'warning' : ''}`} style={{ left: `${n.x * 100}%`, top: `${n.y * 100}%` }}><b>{n.focused && <span aria-label="Focused target">&#9671; </span>}{n.stunned ? 'STAGGERED · RIPOSTE' : n.tell && engine ? tellText(n.tell, engine.sim.combat).text : n.warning ? '!' : n.name}</b>{typeof n.health === 'number' && <i><span style={{ width: `${clamp(n.health) * 100}%` }} /></i>}{typeof n.poise === 'number' && n.poise > 0.02 && <i style={{ height: 2, marginTop: 2, background: '#1b2224' }}><span style={{ width: `${clamp(n.poise) * 100}%`, background: '#f0c45a' }} /></i>}</div>)}
      </div>
      <span className="lab-crosshair" aria-hidden="true" />
      {!panel && (r.callout || r.notice || r.scenePrompt) && <div className={`lab-game-notice${r.danger ? ' is-danger' : ''}`}>{r.callout || r.notice || r.scenePrompt}</div>}
      <aside className="lab-live-data" aria-label="Live readings">
        {r.sail ? <>
          <div className="lab-wind-read"><div className="lab-wind-dial"><Compass size={34} /><ArrowUp size={22} style={{ transform: `rotate(${toDegrees(r.relative)}deg)` }} /></div><div><span>APPARENT WIND · {bearing(r.heading)}</span><strong>{(r.pace * 1.94).toFixed(1)} <small>KN</small></strong><em>{Math.abs(r.angle) < .63 ? 'In irons · tack' : `Wind ${(r.wind * 1.94).toFixed(0)} kn`}</em></div></div>
          <Meter title="Sail trim" value={r.trim} tone="gold" caption={`${Math.round(r.trim * 100)} / ${Math.round(r.desired * 100)}`} />
          <Meter title="Hull" value={r.hull} tone="teal" />
          {mode === 'broadside' && chart && <div className="lab-reloads"><span><kbd>Q</kbd> Port <b>{r.port > 0 ? `${r.port.toFixed(1)}s` : 'Ready'}</b></span><span><kbd>R</kbd> Starboard <b>{r.starboard > 0 ? `${r.starboard.toFixed(1)}s` : 'Ready'}</b></span></div>}
          {r.hook && <><Meter title={r.hook.phase === 'waiting' ? 'Waiting for a bite' : 'Line tension'} value={r.hook.tension} tone={r.hook.tension > .78 ? 'red' : 'blue'} /><Meter title="Reel progress" value={r.hook.progress} tone="teal" /></>}
        </> : <>
          <div className="lab-metric-title"><Wind size={15} />{r.water ? 'In the water' : r.glide ? 'Gliding' : r.region}<b>{r.pace.toFixed(1)} m/s</b></div>
          <Meter title="Vitality" value={r.hp} tone="red" /><Meter title="Stamina" value={r.stamina} tone="teal" />
          <Meter title={r.water ? 'Breath' : 'Spirit'} value={r.water ? r.breath : r.spirit} tone="blue" />
        </>}
      </aside>
      <div className="lab-game-dock"><span>v{VERSION} <b>·</b> {quality} <b>·</b> {frame.fps ? `${frame.fps} FPS` : 'LIVE'}</span><div className="lab-game-keys">{bindings[trial.id].map((b) => <span key={b.key}><kbd>{b.key}</kbd>{b.label}</span>)}</div><span><kbd>Esc</kbd> Pause</span></div>
      {!panel && <div className="lab-touch-controls">
        <div className="lab-touch-dir"><Action control="forward" engine={engine} label="Move forward"><ArrowUp size={17} /></Action><Action control="left" engine={engine} label="Move left"><ArrowLeft size={17} /></Action><Action control="back" engine={engine} label="Move back"><ArrowDown size={17} /></Action><Action control="right" engine={engine} label="Move right"><ArrowRight size={17} /></Action></div>
        <div className="lab-touch-actions">
          {forward ? <><Action control="crouch" engine={engine} label="Sheet in">Trim −</Action><Action control="storm" engine={engine} label="Ease sheet">Trim ＋</Action><Action control="sunburst" engine={engine} label="Fire port broadside">Port</Action><Action control="call" engine={engine} label="Fire starboard broadside">Starboard</Action>{mode === 'broadside' ? <><Action control="jump" engine={engine} label="Brace">Brace</Action><Action control="dive" engine={engine} label="Board">Board</Action></> : <Action control="tidecall" engine={engine} label="Cast or reel">Reel</Action>}</> : <><Action control="jump" engine={engine} label="Jump or glide">Jump</Action><Action control="dodge" engine={engine} label="Dodge">Dodge</Action><Action control={mode === 'swim' ? 'dive' : 'guard'} engine={engine} label={mode === 'swim' ? 'Dive' : 'Guard'} aim={mode !== 'swim'}>{mode === 'swim' ? 'Dive' : 'Guard'}</Action><Action control={mode === 'magic' ? 'tidecall' : 'attack'} engine={engine} label={mode === 'magic' ? 'Tidecall' : 'Strike'} aim={mode !== 'magic'}>{mode === 'magic' ? 'Tide' : 'Strike'}</Action>{mode === 'magic' && <><Action control="sunburst" engine={engine} label="Sunburst">Sun</Action><Action control="vision" engine={engine} label="Spirit vision">Vision</Action></>}</>}
          {!forward && (r.battle || r.foes) && <Action control="kick" engine={engine} label="Kick">Kick</Action>}
          <Action control="interact" engine={engine} label="Interact">Use</Action>
          {!forward && (r.battle || r.foes) && <Action control="touchFocus" engine={engine} label="Focus">Focus</Action>}
        </div>
      </div>}
    </>}
    </div>
    {!ready && <div className="lab-loading" style={{ backgroundImage: `linear-gradient(0deg,#0b1418f8,#0a1418b0),url(${trial.image})` }}><div className="lab-loading-card">
      <Compass size={41} /><span className="lab-eyebrow"><i />TIDEBORN PLAYTEST</span><h1>{scenario.name}</h1>
      <p>{error || (chart ? 'Preparing the tactical chart…' : 'Preparing terrain, sails, and living biomes…')}</p>
      {error ? <div className="lab-loading-actions"><button className="lab-btn lab-btn-gold" onClick={() => reset()}><RotateCcw size={16} />Retry</button>{!chart && <button className="lab-btn lab-btn-ghost" onClick={() => reset(true)}>Play Chart Mode<ChevronRight size={16} /></button>}<Link className="lab-text-link" href="/lab#systems">Back to the hub</Link></div> : <div className="lab-loading-progress" role="progressbar" aria-label="World loading" aria-valuenow={Math.round(progress * 100)}><i style={{ width: `${Math.max(3, progress * 100)}%` }} /><b>{Math.round(progress * 100)}%</b></div>}
    </div></div>}
    {ready && panel && card && <ResultCard card={card} mode={mode} quality={quality} difficulty={difficulty} chart={chart} report={report} onRetry={() => reset()} onRecord={saveRun} />}
    {ready && panel && !card && panel.type !== 'result' && <div className="lab-game-overlay" role="dialog" aria-modal="true" aria-label={panel.type === 'defeat' ? 'Trial ended' : 'Playtest paused'}><div className="lab-pause-card">
      <span className="lab-eyebrow"><i />{r?.done ? 'RUN COMPLETE' : 'TIDEBORN PLAYTEST'}</span>
      <span className="lab-pause-field">{chart ? 'TACTICAL CHART' : `FIELD TEST ${trial.number}`}</span>
      <h2>{panel.type === 'defeat' ? 'Trial Ended' : panel.title || 'Playtest Paused'}</h2>
      <p>{panel.lines?.[0]?.split('|').at(-1) || (panel.type === 'defeat' ? 'Relaunch this scenario to try another approach.' : `${scenario.name} · ${r?.elapsed ?? 0}s in the field`)}</p>
      {r && <p className="lab-pause-tip"><b>{r.done ? 'Objective complete.' : `Field objective: ${r.objective || scenario.name}.`}</b> {r.done ? 'Keep exploring or record this run from the pause menu.' : gameTips[mode]}{!r.sail && ` ${r.water ? 'In the water' : r.glide ? 'Gliding' : r.region} · ${r.pace.toFixed(1)} m/s.`}</p>}
      {reportSummary && <div className="lab-report-summary"><b>{reportSummary.meters} m</b> traveled · <b>{reportSummary.actions}</b> actions · <b>{reportSummary.parries}</b> parries</div>}
      <div className="lab-pause-actions">
        {panel.type !== 'defeat' && <button autoFocus className="lab-btn lab-btn-gold" onClick={() => { panel.finish?.(); resume() }}><Play size={15} fill="currentColor" />Resume</button>}
        <button className="lab-btn lab-btn-ghost" onClick={() => reset()}><RotateCcw size={15} />Restart trial</button>
        <button className="lab-btn lab-btn-ghost" disabled={report === 'sending' || report === 'saved'} onClick={saveRun}><Flag size={15} />{report === 'saved' ? 'Run recorded' : report === 'sending' ? 'Recording…' : 'Record run'}</button>
        <Link className="lab-text-link" href="/lab#systems"><ArrowLeft size={15} />Return to Playtests</Link>
      </div>
      {report === 'error' && <p role="alert">The report was not recorded. Try again before leaving the trial.</p>}
      {!chart && <button className="lab-text-link lab-chart-switch" onClick={() => reset(true)}>Restart in tactical chart mode <ChevronRight size={13} /></button>}
    </div></div>}
  </main>
}
