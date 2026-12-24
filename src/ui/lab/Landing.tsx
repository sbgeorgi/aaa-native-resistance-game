'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Keyboard, Leaf, MapPin, Menu, PawPrint, Play, Sailboat, Sparkles, Swords, Wind, X } from 'lucide-react'
import { bindings, locations, qualities, trials, type LabQuality, type ScenarioId, type Trial, type TrialId } from '@/lib/trials'
import { FloraExplorer } from './FloraExplorer'

const icons = { sailing: Sailboat, combat: Swords, traversal: Sparkles, world: Leaf, bestiary: PawPrint }
const slides = [
  { image: '/images/windward-passage.jpg', name: 'Windward Passage', context: 'CENIZA COAST', position: 'center 56%', trial: null },
  { image: '/images/combat-trial.jpg', name: 'The Sparring Court', context: 'AROA HIGHLANDS', position: 'center 48%', trial: 'combat' },
  { image: '/images/traversal-trial.jpg', name: 'Below the Reef', context: 'GUANÍ ATOLL', position: 'center 46%', trial: 'traversal' },
  { image: '/images/living-world.jpg', name: 'Maruva Rainwood', context: 'WESTERN ISLES', position: 'center 50%', trial: 'world' },
] as const

export function Crest({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M24 2 46 24 24 46 2 24 24 2Z" stroke="currentColor" strokeOpacity=".40" />
    <circle cx="24" cy="24" r="15" stroke="currentColor" strokeOpacity=".75" />
    <path d="M24 5.5 27 21 42.5 24 27 27 24 42.5 21 27 5.5 24 21 21 24 5.5Z" fill="currentColor" fillOpacity=".2" stroke="currentColor" strokeWidth=".8" />
    <path d="M24 9v15h15M24 39V24H9M14.5 14.5 19 19m10 10 4.5 4.5m0-19L29 19M19 29l-4.5 4.5" stroke="currentColor" strokeWidth=".95" />
    <circle cx="24" cy="24" r="2.35" fill="currentColor" />
  </svg>
}

function Ornament({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`lab-eyebrow ${className}`}><i aria-hidden="true" />{children}</span>
}

function Dialog({ label, close, children, wide }: { label: string; close: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    node?.showModal()
    const body = document.body
    const old = body.style.overflow
    body.style.overflow = 'hidden'
    // the node is removed with its owner, so the browser's own focus return does not run: give focus back by hand
    return () => { node?.close(); body.style.overflow = old; if (opener?.isConnected) opener.focus() }
  }, [])
  return <dialog ref={ref} className={`lab-dialog ${wide ? 'lab-dialog-wide' : ''}`} aria-label={label} aria-modal="true"
    onCancel={(event) => { event.preventDefault(); close() }} onClick={(event) => { if (event.target === event.currentTarget) close() }}>
    <div className="lab-dialog-inner">
      <button className="lab-icon lab-dialog-close" onClick={close} aria-label="Close dialog"><X size={20} /></button>
      {children}
    </div>
  </dialog>
}

function TrialDialog({ trial }: { trial: Trial }) {
  const [active, setActive] = useState<ScenarioId>(trial.scenarios[0].id)
  const [quality, setQuality] = useState<LabQuality>('Balanced')
  const [difficulty, setDifficulty] = useState<'Story' | 'Normal' | 'Hard'>('Normal')
  const scenario = trial.scenarios.find((s) => s.id === active) ?? trial.scenarios[0]
  const Icon = icons[trial.id]
  return <>
    <div className="lab-dialog-art" style={{ backgroundImage: `linear-gradient(0deg,#101819 1%,#10181932 86%),url(${trial.image})` }} />
    <div className="lab-dialog-body">
      <Ornament>PLAYTEST {trial.number}</Ornament>
      <h2><Icon size={27} aria-hidden="true" />{trial.name}</h2>
      <div className="lab-scenarios" aria-label="Choose a scenario">
        {trial.scenarios.map((s) => <button key={s.id} type="button" className={s.id === active ? 'selected' : ''} onClick={() => setActive(s.id)} aria-pressed={s.id === active}>{s.name}</button>)}
      </div>
      <p className="lab-trial-detail">{scenario.detail}</p>
      <div className="lab-mini-keys">{bindings[trial.id].slice(0, 4).map((b) => <span key={b.key}><kbd>{b.key}</kbd>{b.label}</span>)}</div>
      <div className="lab-dialog-actions">
        <label className="lab-quality">Graphics<select value={quality} onChange={(event) => setQuality(event.target.value as LabQuality)}>{qualities.map((q) => <option key={q}>{q}</option>)}</select></label>
        <label className="lab-quality">Difficulty<select value={difficulty} onChange={(event) => setDifficulty(event.target.value as typeof difficulty)}><option>Story</option><option value="Normal">Standard</option><option>Hard</option></select></label>
        <Link className="lab-btn lab-btn-gold" href={`/play?mode=${scenario.id}&quality=${quality}&difficulty=${difficulty}`}><Play size={16} fill="currentColor" />Launch Playtest</Link>
      </div>
      <p className="lab-dialog-foot">Free-play session · Does not change your campaign save</p>
    </div>
  </>
}

function ControlsDialog() {
  const [mode, setMode] = useState<TrialId>('sailing')
  return <div className="lab-dialog-body lab-controls-body">
    <Ornament>PLAYER REFERENCE</Ornament><h2><Keyboard size={28} />Field Controls</h2>
    <div className="lab-scenarios" aria-label="Controls by system">{trials.map((t) => <button key={t.id} className={t.id === mode ? 'selected' : ''} onClick={() => setMode(t.id)} aria-pressed={t.id === mode}>{t.name}</button>)}</div>
    <dl className="lab-key-list">
      {bindings[mode].map((b) => <div key={b.key}><dt><kbd>{b.key}</kbd></dt><dd><strong>{b.label}</strong><span>{b.text}</span></dd></div>)}
      <div><dt><kbd>Esc</kbd></dt><dd><strong>Pause</strong><span>Pause the world, restart the trial, or return to the hub.</span></dd></div>
    </dl>
    <p className="lab-dialog-foot">On a touch screen, use the on-screen movement and action controls.</p>
  </div>
}

function Atlas() {
  const [current, setCurrent] = useState(0)
  const region = locations[current]
  const mapPositions = [[50,52],[71.6,64.8],[24.6,36.1],[24.2,62.6],[40.9,22.1],[69.5,18.7]]
  return <section className="lab-atlas-section lab-section" id="atlas" aria-labelledby="atlas-title">
    <div className="lab-width">
      <div className="lab-section-head">
        <div><Ornament>02 / WORLD ATLAS</Ornament><h2 id="atlas-title">The Living Isles</h2></div>
        <p>Find a new shore, from mangrove channels to the ash-lined ridges of Ceniza.</p>
      </div>
      <div className="lab-atlas-layout">
        <div className="lab-atlas-map" aria-label="Map of the Sovereign Isles">
          <div className="lab-map-inner">
            <Image src="/art/chart.webp" alt="Relief and bathymetry of the Sovereign Isles" fill sizes="620px" unoptimized />
            <div className="lab-map-shade" />
            {locations.map((loc, i) => <button key={loc.name} className={`lab-map-pin ${i === current ? 'selected' : ''}`} style={{ left: `${mapPositions[i][0]}%`, top: `${mapPositions[i][1]}%` }} onClick={() => setCurrent(i)} aria-label={loc.name} aria-pressed={i === current}><i /><span>{loc.name}</span></button>)}
          </div>
          <span className="lab-chart-label">SURVEY CHART <b>·</b> NO. 01</span><Crest className="lab-chart-crest" />
          <div className="lab-chart-scale"><i /> 250 M</div>
        </div>
        <article className="lab-region" key={region.name}>
          <div className="lab-region-image"><Image src={region.image} alt="" fill sizes="460px" unoptimized /><span>FIELD SITE {region.index}</span></div>
          <div className="lab-region-copy">
            <Ornament>{region.biome}</Ornament><h3>{region.name}</h3><p>{region.description}</p>
            <div><Link href={`/play?mode=${region.mode}`} className="lab-text-link">Explore region <ArrowUpRight size={15} /></Link>
              <span className="lab-region-arrows"><button className="lab-icon" aria-label="Previous island" onClick={() => setCurrent((current + locations.length - 1) % locations.length)}><ChevronLeft size={18} /></button><button className="lab-icon" aria-label="Next island" onClick={() => setCurrent((current + 1) % locations.length)}><ChevronRight size={18} /></button></span></div>
          </div>
        </article>
      </div>
    </div>
  </section>
}

const plates = [
  { biome: 'Saltwater Coast', name: 'Red Mangrove', slug: 'red-mangrove', sci: 'Rhizophora mangle' },
  { biome: 'Rainwood', name: 'Orange Heliconia', slug: 'orange-heliconia', sci: 'Heliconia latispatha' },
  { biome: 'Cloud Forest', name: 'White Nun Orchid', slug: 'white-nun-orchid', sci: 'Lycaste virginalis' },
  { biome: 'Dry Forest', name: 'Red Frangipani', slug: 'red-frangipani', sci: 'Plumeria rubra' },
]

export function Landing() {
  const [slide, setSlide] = useState(0)
  const [dialog, setDialog] = useState<TrialId | 'controls' | 'flora' | null>(null)
  const [plant, setPlant] = useState('')
  const [mobileNav, setMobileNav] = useState(false)
  const [section, setSection] = useState('overview')
  const scene = slides[slide]
  const activeTrial = trials.find((item) => item.id === dialog)
  function browse(slug = '') { setPlant(slug); setDialog('flora') }
  function go(key: string) { setSection(key); setMobileNav(false) }
  useEffect(() => {
    const update = () => setSection(location.hash.replace('#', '') || 'overview')
    update(); window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  const navigation = <>
    <a className={section === 'overview' ? 'active' : ''} href="#overview" onClick={() => go('overview')}>Overview</a>
    <a className={section === 'systems' ? 'active' : ''} href="#systems" onClick={() => go('systems')}>Playtests</a>
    <a className={section === 'atlas' ? 'active' : ''} href="#atlas" onClick={() => go('atlas')}>World Atlas</a>
    <a className={section === 'forge' ? 'active' : ''} href="#forge" onClick={() => go('forge')}>Flora Forge</a>
  </>
  return <div className="lab-site" id="overview">
    <a className="lab-skip" href="#systems">Skip to playtests</a>
    <header className="lab-header">
      <div className="lab-width lab-header-inner">
        <a className="lab-brand" href="#overview" onClick={() => go('overview')} aria-label="Tideborn home"><Crest /><span><strong>TIDEBORN</strong><small>SOVEREIGN ISLES</small></span></a>
        <nav className="lab-navigation" aria-label="Main navigation">{navigation}</nav>
        <div className="lab-header-actions">
          <button className="lab-icon lab-keyboard" aria-label="Show controls" title="Show controls" onClick={() => setDialog('controls')}><Keyboard size={19} /></button>
          <Link href="/campaign" className="lab-btn lab-btn-nav"><Play size={14} fill="currentColor" />Campaign</Link>
          <button className="lab-icon lab-menu" aria-label={mobileNav ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileNav} onClick={() => setMobileNav(!mobileNav)}>{mobileNav ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
      </div>
      {mobileNav && <nav className="lab-mobile-navigation" aria-label="Mobile navigation">{navigation}<button onClick={() => { setMobileNav(false); setDialog('controls') }}>Field Controls</button></nav>}
    </header>
    <main>
      <section className="lab-hero" aria-label="Tideborn: Sovereign Isles">
        <div key={scene.image} className="lab-hero-picture">
          <Image src={scene.image} alt="" fill preload={slide === 0} unoptimized sizes="100vw" style={{ objectPosition: scene.position }} />
        </div>
        <div className="lab-hero-shade" aria-hidden="true" />
        <div className="lab-width lab-hero-content">
          <div className="lab-hero-copy">
            <Ornament>THE LIVING WORLD UPDATE</Ornament>
            <h1><span>Tideborn</span><small>Sovereign Isles</small></h1>
            <div className="lab-hero-rule" aria-hidden="true"><i /></div>
            <p>Master wind and wave, fight with intent, and explore a living archipelago inspired by Central America.</p>
            <div className="lab-hero-actions">
              <Link className="lab-btn lab-btn-gold" href={scene.trial ? `/play?mode=${trials.find((t) => t.id === scene.trial)?.scenarios[0].id}` : '/play?mode=sail'}><Play size={17} fill="currentColor" />Enter the World</Link>
              <a className="lab-btn lab-btn-ghost" href="#systems" onClick={() => go('systems')}>Explore Systems<ArrowDown size={16} /></a>
            </div>
          </div>
          <div className="lab-hero-foot">
            <div className="lab-scene-label" aria-live="polite"><MapPin size={16} /><span>{scene.name}</span><i /> <small>{scene.context}</small></div>
            <div className="lab-carousel" aria-label="Cinematic scenes">
              <button className="lab-icon" aria-label="Previous scene" onClick={() => setSlide((slide + slides.length - 1) % slides.length)}><ChevronLeft size={19} /></button>
              <div className="lab-carousel-count"><b>{String(slide+1).padStart(2, '0')}</b><i />04</div>
              <button className="lab-icon" aria-label="Next scene" onClick={() => setSlide((slide + 1) % slides.length)}><ChevronRight size={19} /></button>
            </div>
          </div>
        </div>
      </section>

      <section id="systems" className="lab-systems lab-section" aria-labelledby="systems-title">
        <div className="lab-width">
          <div className="lab-section-head lab-systems-head">
            <div><Ornament>01 / THE PLAYTEST LAB</Ornament><h2 id="systems-title">Gameplay Systems</h2></div>
            <span className="lab-live"><i />{trials.length} LIVE PLAYTESTS</span>
          </div>
          <div className="lab-trial-grid">
            {trials.map((trial) => { const Icon = icons[trial.id]; return <button className="lab-trial-card" key={trial.id} onClick={() => setDialog(trial.id)}>
              <div className="lab-card-image"><Image src={trial.image} alt="" fill sizes="(max-width: 630px) 92vw, (max-width: 980px) 45vw, 20vw" unoptimized /><span className="lab-card-number">{trial.number}</span><span className="lab-card-icon"><Icon size={21} /></span><div className="lab-card-title"><h3>{trial.name}</h3><ArrowUpRight size={16} className="lab-card-arrow" /></div></div>
              <div className="lab-card-info"><p>{trial.subtitle}</p><span className="lab-card-tag">{trial.tag}</span></div>
            </button> })}
          </div>
        </div>
      </section>

      <Atlas />

      <section className="lab-forge-section lab-section" id="forge" aria-labelledby="forge-title">
        <div className="lab-width">
          <div className="lab-section-head">
            <div><Ornament>03 / VEGETATION PIPELINE</Ornament><h2 id="forge-title">The Flora Forge</h2></div>
            <button className="lab-btn lab-btn-ghost" onClick={() => browse()}>Browse Flora<ArrowUpRight size={16} /></button>
          </div>
          <div className="lab-forge-intro"><p>Explore the plants behind the isles. Each specimen is built in Blender from a seeded growth pattern, with variants for the canopy, shoreline, forest floor, and volcanic slopes.</p><div><span><b>60</b> SPECIES</span><span><b>300</b> 3D ASSETS</span><span><b>04</b> HABITATS</span></div></div>
          <div className="lab-plate-grid">
            {plates.map((p) => <button className="lab-plate" key={p.slug} onClick={() => browse(p.slug)}>
              <div className="lab-plate-art"><Image src={`/flora/plates/${p.slug}.png`} alt="" fill sizes="270px" unoptimized /><span>{p.biome}</span></div>
              <div className="lab-plate-copy"><div><strong>{p.name}</strong><em>{p.sci}</em></div><ArrowUpRight size={16} /></div>
            </button>)}
          </div>
        </div>
      </section>
    </main>
    <footer className="lab-footer"><div className="lab-width"><a className="lab-brand" href="#overview" onClick={() => go('overview')}><Crest /><span><strong>TIDEBORN</strong><small>SOVEREIGN ISLES</small></span></a><p><Wind size={14} /> World playtest · WebGL 2</p><Link className="lab-text-link" href="/campaign">Open Campaign <ArrowRight size={15} /></Link></div></footer>
    {dialog === 'controls' && <Dialog close={() => setDialog(null)} label="Field Controls"><ControlsDialog /></Dialog>}
    {activeTrial && <Dialog close={() => setDialog(null)} label={activeTrial.name}><TrialDialog key={activeTrial.id} trial={activeTrial} /></Dialog>}
    {dialog === 'flora' && <Dialog close={() => setDialog(null)} label="Flora Forge specimen browser" wide><FloraExplorer initial={plant} /></Dialog>}
  </div>
}

export function BackToLab() { return <Link href="/" className="lab-text-link"><ArrowLeft size={16} />Return to the hub</Link> }
