'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Backpack, BookOpen, ChevronLeft, ChevronRight, Compass, Diamond, Flag, Gamepad2, Keyboard, Landmark, Map, MapPin, Maximize, Mountain, Play, ScrollText, Settings2, Shell, Swords, Volume2, VolumeX, Waves, X } from 'lucide-react'
import { scenes } from '@/content'
import type { Journey } from '@/game/world'
export type Page = 'campaign' | 'atlas' | 'journal' | 'inventory'
export function Sigil({ size = 42 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" className="sigil"><g stroke="currentColor" strokeWidth="1.6"><path d="m32 2 5 11 12 1-4 11 13 7-13 6 5 12-13 1-5 11-6-12-12-1 5-11-13-6 13-7-5-11 12-1Z"/><path d="m32 9 20 23-20 23L12 32Z"/><path d="m32 16 13 16-13 15-13-15Z"/><path d="M32 2v14m0 31v15M6 32h13m26 0h13"/><circle cx="32" cy="32" r="9"/><path d="m32 25 5 7-5 7-5-7Z" fill="currentColor"/></g><path d="m9 10 10 6-4 4Zm46 0-10 6 4 4ZM9 54l10-6-4-4Zm46 0-10-6 4-4Z" fill="currentColor"/></svg>
}
const navigation = [{ id: 'campaign', label: 'Campaign', Icon: Swords }, { id: 'atlas', label: 'World atlas', Icon: Map }, { id: 'journal', label: 'Journal', Icon: BookOpen }, { id: 'inventory', label: 'Inventory', Icon: Backpack }] as const
export function Header({ page, navigate, audio, sound, settings, profile }: { page: Page; navigate: (p: Page) => void; audio: boolean; sound: () => void; settings: () => void; profile: () => void }) {
  return <header className="topbar"><button className="brand" onClick={()=>navigate('campaign')} aria-label="Tideborn campaign home"><Sigil/><span className="brand-words"><strong>Tideborn</strong><small>Sovereign Isles</small></span></button>
    <nav aria-label="Campaign navigation">{navigation.map(({ id,label,Icon })=><button key={id} onClick={()=>navigate(id)} className={'nav-item '+(page===id?'is-active':'')} aria-current={page===id?'page':undefined}><Icon size={16} strokeWidth={1.5}/><span>{label}</span></button>)}</nav>
    <div className="header-tools"><button className="icon-btn sound-btn" title={audio?'Mute ambience':'Enable ambience'} aria-label={audio?'Mute ambience':'Enable ambience'} onClick={sound}>{audio?<Volume2/>:<VolumeX/>}</button><button className="icon-btn" title="Settings" aria-label="Settings" onClick={settings}><Settings2/></button><span className="tool-separator"/><button className="player-profile" onClick={profile} aria-label="Amana character profile"><span className="avatar"/><span><small>ISLAND GUARDIAN</small><strong>Amana</strong></span></button></div>
  </header>
}
export const showcases = [...scenes, { name: 'The Star Vault', island: 'Itana Island', area: 'The Star Court', image: '/art/star-vault.jpg', kind: 'Subterranean sanctuary', alt: 'Golden light falls through the ceiling of a hidden stone sanctuary.' }]
export function Hub({ journey, start, guide, navigate, temple }: { journey: Journey; start: () => void; guide: () => void; navigate: (p: Page) => void; temple: () => void }) {
  const [slide, setSlide] = useState(0)
  const scene=showcases[slide]
  const cards = [
    { name:'World atlas', subtitle:'Chart the archipelago', tag:'EXPLORATION', image:'/art/eastern-cliffs.webp', Icon:Compass, action:()=>navigate('atlas') },
    { name:'Quest journal', subtitle:'Stories of the resistance', tag:'NARRATIVE', image:'/art/expedition-journal.webp', Icon:ScrollText, action:()=>navigate('journal') },
    { name:'Armory & cache', subtitle:'Equipment and provisions', tag:'EQUIPMENT', image:'/art/expedition-armory.webp', Icon:Swords, action:()=>navigate('inventory') },
    { name:'Temple depths', subtitle:'Secrets beneath the isles', tag:'DUNGEONS', image:'/art/star-vault.webp', Icon:Landmark, action:temple },
  ]
  return <main className="hub"><section className="hero" aria-label="Tideborn Sovereign Isles campaign"><img className="hero-art" key={scene.image} src={scene.image} alt={scene.alt} fetchPriority="high"/><div className="hero-shade"/><div className="hero-grain"/>
    <div className="hero-content"><div className="era-label"><span className="era-rule"/><span>The Caribbean</span><i/>1512</div><h1>Tideborn</h1><div className="hero-subtitle"><span/>Sovereign Isles<span/></div>
    <div className="hero-copy">An empire on the horizon. An ancient power within.<br/>Unite the islands. Reclaim your homeland.</div>
    <div className="hero-actions"><button className="gold-btn enter-world" onClick={start}><Play size={14} fill="currentColor"/>{journey.playtime>0?'Continue journey':'Enter world'}<ArrowRight size={17}/></button><button className="glass-btn" onClick={guide}><BookOpen size={16}/>Field guide</button></div>
    <div className="campaign-meta"><span><Gamepad2 size={13}/>Single player</span><b>◆</b><span>Open world</span><b>◆</b><span>Story campaign</span></div></div>
    <div className="showcase"><div className="showcase-copy"><span className="small-label"><MapPin size={11}/>Region spotlight</span><h2>{scene.name}</h2><div className="showcase-island">{scene.island}</div></div><div className="carousel"><button onClick={()=>setSlide((slide+3)%4)} aria-label="Previous region"><ChevronLeft size={15}/></button><span><b>0{slide+1}</b> / 04</span><button onClick={()=>setSlide((slide+1)%4)} aria-label="Next region"><ChevronRight size={15}/></button></div></div>
    <div className="hero-track" aria-label="Region previews">{showcases.map((s,i)=><button key={s.name} aria-label={`Preview ${s.name}`} aria-pressed={slide===i} onClick={()=>setSlide(i)} className={slide===i?'selected':''}/>)}</div>
  </section>
  <section className="expedition-hub"><div className="section-heading"><div className="heading-ornament"><Diamond size={13}/></div><h2>Expedition hub</h2><span className="heading-rule"/><span className="quick-label">Quick access</span></div><div className="expedition-grid">{cards.map(({name,subtitle,tag,image,Icon,action})=><button className="expedition-card" onClick={action} key={name}><img src={image} alt=""/><span className="card-shade"/><span className="card-tag"><Icon size={12}/>{tag}</span><div className="card-bottom"><div><h3>{name}</h3><p>{subtitle}</p></div><ChevronRight className="card-arrow" size={19}/></div><span className="card-corner"/></button>)}</div></section></main>
}
export function Footer({ controls, fullscreen, synced, playing=false }: { controls: () => void; fullscreen: () => void; synced: string; playing?: boolean }) {
 return <footer className="statusbar"><div className="status-left"><span className="status-light"/>{playing?'World active':'System ready'}<i/><span className="save-label">{synced}</span></div><div className="footer-right"><button onClick={controls}><Keyboard size={14}/>Controls</button><button onClick={fullscreen}><Maximize size={13}/>Fullscreen</button><i/><span>v3.0</span></div></footer>
}
export function PageTitle({ eyebrow, title, description, children }: { eyebrow:string;title:string;description:string;children?:ReactNode }) {
 return <div className="page-title"><div><span className="small-label"><Diamond size={11}/>{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{children}</div>
}
export function Modal({ title, eyebrow, close, children, wide=false, className='' }: { title:string;eyebrow?:string;close:()=>void;children:ReactNode;wide?:boolean;className?:string }) {
 const ref=useRef<HTMLDivElement>(null); const onclose=useRef(close);onclose.current=close
 useEffect(()=>{ const previous=document.activeElement as HTMLElement|null;const old=document.body.style.overflow;document.body.style.overflow='hidden';ref.current?.focus(); const handle=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();onclose.current()} if(e.key==='Tab'){const nodes=ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, select, [tabindex="0"]');if(!nodes?.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}};window.addEventListener('keydown',handle,true);return()=>{document.body.style.overflow=old;window.removeEventListener('keydown',handle,true);previous?.focus()}},[])
 return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`modal ${wide?'wide':''} ${className}`}><div className="modal-header"><div>{eyebrow&&<div className="small-label"><Diamond size={10}/>{eyebrow}</div>}<h2>{title}</h2></div><button onClick={close} className="icon-btn boxed" aria-label="Close dialog"><X size={18}/></button></div>{children}</div></div>
}
export function EmptyState({ title, text }: { title:string;text:string }) {return <div className="empty-state"><Shell size={32}/><h3>{title}</h3><p>{text}</p></div>}
export const guideCategories=[{name:'The world',Icon:Compass},{name:'People',Icon:Flag},{name:'Wildlife',Icon:Waves},{name:'History',Icon:Mountain}]
