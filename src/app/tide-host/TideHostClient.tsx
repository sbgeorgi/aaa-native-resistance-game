'use client'

import { useEffect, useRef, useState } from 'react'
import { SharedWorld } from '@/game/shared-world'
import { TideHost, type SlotRuntime, type SlotView } from '@/game/tide-host'
import { Landing } from '@/ui/lab/Landing'
import { Front, type MenuCommand } from '@/ui/Title'
import { Hud } from '@/ui/Hud'
import { Panels } from '@/ui/Panels'
import { ZoneStar } from '@/ui/ZoneStar'
import { VERSION } from '@/game/version'
import { clamp } from '@/game/world'
import { defaults } from '@/game/catalog'
import type { Engine } from '@/game/engine'
import type { Overlay } from '@/game/simulation'
import { SlotFrame } from './SlotFrame'
import '@/app/play/game.css'
import '@/app/campaign/campaign-theme.css'
import '@/ui/theme-b.css'
import { UI_ATTRS_B } from '@/ui/ui-attrs-b'
import '@/app/campaign/play.css'
import '@/app/campaign/panels.css'

function MeterBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 10, color: '#e6edf0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{label}</span>
        <b>{Math.round(clamp(value) * 100)}%</b>
      </div>
      <div style={{ height: 5, background: 'rgba(12,24,28,0.85)', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ width: `${clamp(value) * 100}%`, height: '100%', background: color }} />
      </div>
    </div>
  )
}

function slotEngineAdapter(sr: SlotRuntime): Engine {
  return {
    sim: sr.sim,
    pause: (p?: Overlay['type']) => {
      sr.panel = { type: p ?? 'pause' }
      if (sr.sim) sr.sim.paused = true
      sr.emitViewPublic()
    },
    resume: () => sr.closePanel(),
    project: (p: { x: number; z: number }, h: number) => sr.project(p, h),
  } as unknown as Engine
}

export function TideHostClient() {
  const [status, setStatus] = useState('Loading shared Tideborn world…')
  const [progress, setProgress] = useState(0)
  const [gpu, setGpu] = useState('')
  const [slotCount, setSlotCount] = useState(8)
  const [views, setViews] = useState<Record<number, SlotView>>({})
  const [revisions, setRevisions] = useState<Record<number, number>>({})
  const [notes, setNotes] = useState<Record<number, string>>({})
  const hostRef = useRef<TideHost | null>(null)
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([])
  const tileRefs = useRef<(HTMLDivElement | null)[]>([])
  const iframeRefs = useRef<(HTMLIFrameElement | null)[]>([])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const wsUrl = params.get('ws') || 'ws://127.0.0.1:3346/host'
    const nSlots = Math.max(1, Math.min(16, Number(params.get('slots') || '8')))
    setSlotCount(nSlots)
    let dead = false
    void (async () => {
      try {
        const world = await SharedWorld.get((n) => {
          if (!dead) setProgress(n)
        })
        if (dead) return
        setGpu(world.gpuRenderer)
        setStatus('Connected to shared RTX WebGL2 world')
        const host = new TideHost(world, nSlots, (v) => {
          if (!dead) setViews((prev) => ({ ...prev, [v.slot]: v }))
        })
        hostRef.current = host
        for (let i = 0; i < nSlots; i++) {
          host.slots[i].attachDom(canvasRefs.current[i] ?? null, tileRefs.current[i] ?? null)
          host.slots[i].attachIframe(iframeRefs.current[i] ?? null)
        }
        ;(window as unknown as { __TIDE_HOST__: TideHost }).__TIDE_HOST__ = host
        host.connect(wsUrl)
      } catch (e) {
        if (!dead) setStatus(`Boot error: ${e instanceof Error ? e.message : String(e)}`)
      }
    })()
    return () => {
      dead = true
      hostRef.current?.dispose()
      hostRef.current = null
    }
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    for (let i = 0; i < host.slots.length; i++) {
      host.slots[i].attachDom(canvasRefs.current[i] ?? null, tileRefs.current[i] ?? null)
      host.slots[i].attachIframe(iframeRefs.current[i] ?? null)
    }
  }, [slotCount, gpu, views])

  return (
    <main style={{ background: '#071014', color: '#e6edf0', minHeight: '100vh', margin: 0, padding: 0, fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ display: 'flex', gap: 16, alignItems: 'center', padding: '6px 12px', fontSize: 12, background: '#0c1c22', borderBottom: '1px solid #1e3b44' }}>
        <strong>TIDE HOST v{VERSION}</strong>
        <span>{status}</span>
        <span>{Math.round(progress * 100)}%</span>
        {gpu && <span style={{ color: '#6ef2d6' }}>{gpu}</span>}
        <span>slots={slotCount}</span>
      </header>
      <section style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: 4, alignItems: 'flex-start' }}>
        {Array.from({ length: slotCount }, (_, i) => {
          const v = views[i]
          const w = v?.width ?? 1280
          const h = v?.height ?? 720
          const surface = v?.surface ?? 'play'
          const sr = hostRef.current?.slots[i]
          const bump = () => setRevisions((prev) => ({ ...prev, [i]: (prev[i] ?? 0) + 1 }))
          const setNote = (msg: string) => setNotes((prev) => ({ ...prev, [i]: msg }))
          const journey = sr?.sim?.j ?? sr?.journey ?? null
          const options = journey?.settings ?? defaults
          const openPanel = (p: Overlay) => {
            if (!sr) return
            sr.panel = p
            if (sr.sim) sr.sim.paused = true
            sr.emitViewPublic()
          }
          const closePanel = () => sr?.closePanel()
          const finishPanel = (ans?: string) => {
            if (!sr) return
            const cb = sr.panel?.finish
            sr.closePanel()
            cb?.(ans)
            bump()
          }
          const onTitleAction = (cmd: MenuCommand) => {
            if (!sr) return
            if (cmd === 'continue' || cmd === 'new') {
              sr.open({ mode: 'campaign', width: w, height: h })
            } else {
              openPanel({ type: cmd })
            }
          }
          const configure = (o: typeof options) => {
            if (sr?.sim) sr.sim.configure(o)
            else if (sr?.journey) sr.journey.settings = { ...o }
            bump()
          }
          const showCanvas = surface === 'campaign' || surface === 'play'

          return (
            <div
              key={i}
              ref={(el) => { tileRefs.current[i] = el }}
              data-slot={i}
              data-surface={surface}
              className="tide-slot"
              style={{
                position: 'relative',
                width: w,
                height: h,
                minWidth: w,
                minHeight: h,
                flex: 'none',
                background: '#040a0c',
                overflow: 'hidden',
                border: '1px solid #1b3840',
              }}
            >
              <SlotFrame
                slot={i}
                width={w}
                height={h}
                scrollable={surface === 'landing'}
                onIframe={(el) => {
                  iframeRefs.current[i] = el
                  hostRef.current?.slots[i]?.attachIframe(el)
                }}
              >
                {surface === 'landing' && <Landing />}

                {surface === 'title' && (
                  <div className="campaign-theme" {...UI_ATTRS_B}>
                    <main className={'shell' + (options.largeText ? ' large-text' : '')}>
                      <div inert={!!v?.panel}>
                        <Front
                          active={!v?.panel}
                          saveError=""
                          hasJourney={Boolean(journey)}
                          savedAt={journey?.savedAt}
                          journey={journey ?? undefined}
                          action={onTitleAction}
                          volume={options.volume}
                          soundOn={options.sound}
                          full={() => {}}
                          fullscreen={false}
                          toggle={() => configure({ ...options, sound: !options.sound })}
                        />
                      </div>
                      {v?.panel && sr && (
                        <Panels
                          panel={v.panel}
                          game={sr.sim ? slotEngineAdapter(sr) : null}
                          j={journey}
                          options={options}
                          configure={configure}
                          open={openPanel}
                          close={closePanel}
                          finish={finishPanel}
                          home={closePanel}
                          recover={() => bump()}
                          refresh={bump}
                          fullscreen={() => {}}
                          fs={false}
                          note={setNote}
                          explore={(id, cave) => { sr.open({ mode: cave ? 'wilds' : 'campaign', width: w, height: h }); void id }}
                          version={revisions[i] ?? 0}
                        />
                      )}
                      {notes[i] && <div className="banner-toast" role="status">{notes[i]}</div>}
                    </main>
                  </div>
                )}

                {surface === 'campaign' && (
                  <div className="campaign-theme" {...UI_ATTRS_B}>
                    <main className={'shell' + (options.largeText ? ' large-text' : '')}>
                      <canvas
                        ref={(el) => {
                          canvasRefs.current[i] = el
                          if (sr) sr.attachDom(el, tileRefs.current[i] ?? null)
                        }}
                        className="world"
                        width={w}
                        height={h}
                        style={{ display: showCanvas ? 'block' : 'none', width: '100%', height: '100%' }}
                        aria-label="Sovereign Isles · 3D world"
                      />
                      {v && !v.panel && sr?.sim && (
                        <Hud
                          engine={slotEngineAdapter(sr)}
                          frame={v.frame}
                          coached={() => configure({ ...options, coached: true })}
                          seen={(id) => configure({ ...options, tips: [...(options.tips ?? []), id] })}
                        />
                      )}
                      {v?.panel && sr?.sim && (
                        <Panels
                          panel={v.panel}
                          game={slotEngineAdapter(sr)}
                          j={sr.sim.j}
                          options={sr.sim.j.settings}
                          configure={configure}
                          open={openPanel}
                          close={closePanel}
                          finish={finishPanel}
                          home={closePanel}
                          recover={() => bump()}
                          refresh={bump}
                          fullscreen={() => {}}
                          fs={false}
                          note={setNote}
                          explore={(id, cave) => { sr.open({ mode: cave ? 'wilds' : 'campaign', width: w, height: h }); void id }}
                          version={revisions[i] ?? 0}
                        />
                      )}
                      {notes[i] && <div className="banner-toast" role="status">{notes[i]}</div>}
                    </main>
                  </div>
                )}

                {surface === 'play' && (
                  <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#040a0c', color: '#e6edf0', fontFamily: 'system-ui, sans-serif' }}>
                    <canvas
                      ref={(el) => {
                        canvasRefs.current[i] = el
                        if (sr) sr.attachDom(el, tileRefs.current[i] ?? null)
                      }}
                      width={w}
                      height={h}
                      style={{ display: showCanvas ? 'block' : 'none', width: w, height: h }}
                    />
                    {v && (
                      <>
                        <div style={{ position: 'absolute', top: 8, left: 8, right: 8, display: 'flex', justifyContent: 'space-between', pointerEvents: 'none', fontSize: 11, textShadow: '0 1px 4px #000' }}>
                          <span style={{ background: 'rgba(8,20,24,0.72)', padding: '3px 8px', borderRadius: 4 }}>
                            SLOT {i} · {v.mode.toUpperCase()} · {v.quality} · {v.region}
                          </span>
                          <span style={{ background: 'rgba(8,20,24,0.72)', padding: '3px 8px', borderRadius: 4 }}>
                            {v.lastRenderMs} ms ({v.frame.fps} fps) · seq {v.frameSeq}
                          </span>
                        </div>
                        {!v.panel && v.objective && (
                          <aside style={{ position: 'absolute', top: 38, left: 8, maxWidth: 260, background: 'rgba(8,20,24,0.74)', padding: '6px 10px', borderRadius: 4, fontSize: 11, pointerEvents: 'none' }}>
                            <div style={{ fontSize: 9, color: '#f0c45a', letterSpacing: 1 }}>OBJECTIVE</div>
                            <strong>{v.objective}</strong>
                            {v.distance !== null && <span style={{ marginLeft: 8, color: '#7ee6dc' }}>{v.distance} m</span>}
                          </aside>
                        )}
                        {!v.panel && (
                          <aside style={{ position: 'absolute', bottom: 8, right: 8, width: 160, background: 'rgba(8,20,24,0.74)', padding: 8, borderRadius: 4, display: 'flex', flexDirection: 'column', gap: 5, pointerEvents: 'none' }}>
                            <MeterBar label="Vitality" value={v.hp} color="#e25d4f" />
                            <MeterBar label="Stamina" value={v.stamina} color="#45c4b0" />
                            <MeterBar label="Spirit" value={v.spirit} color="#54a6f2" />
                          </aside>
                        )}
                        {!v.panel && v.frame.labels.map((l, li) => (
                          <div
                            key={`${l.name}-${li}`}
                            style={{ position: 'absolute', left: `${l.x * 100}%`, top: `${l.y * 100}%`, transform: 'translate(-50%, -100%)', fontSize: 10, color: '#fff', background: 'rgba(0,0,0,0.6)', padding: '1px 5px', borderRadius: 3, pointerEvents: 'none' }}
                          >
                            {l.name}
                          </div>
                        ))}
                        {!v.panel && v.inBattle && sr?.sim?.combat && <ZoneStar c={sr.sim.combat} />}
                        {!v.panel && (v.notice || notes[i]) && (
                          <div style={{ position: 'absolute', bottom: 16, left: '50%', transform: 'translateX(-50%)', background: 'rgba(8,20,24,0.85)', padding: '4px 12px', borderRadius: 4, fontSize: 12, pointerEvents: 'none' }}>
                            {notes[i] || v.notice}
                          </div>
                        )}
                        {v.panel && sr?.sim && (
                          <div className="campaign-theme" {...UI_ATTRS_B} style={{ position: 'absolute', inset: 0, zIndex: 50 }}>
                            <Panels
                              panel={v.panel}
                              game={slotEngineAdapter(sr)}
                              j={sr.sim.j}
                              options={sr.sim.j.settings}
                              configure={configure}
                              open={openPanel}
                              close={closePanel}
                              finish={finishPanel}
                              home={closePanel}
                              recover={() => bump()}
                              refresh={bump}
                              fullscreen={() => {}}
                              fs={false}
                              note={setNote}
                              explore={(id, cave) => { sr.open({ mode: cave ? 'wilds' : 'campaign', width: w, height: h }); void id }}
                              version={revisions[i] ?? 0}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </SlotFrame>
            </div>
          )
        })}
      </section>
    </main>
  )
}
