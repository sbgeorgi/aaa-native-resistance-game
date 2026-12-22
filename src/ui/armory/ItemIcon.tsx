'use client'
// Item art for a square tile (0.19). ItemIcon draws a gear item as a picture of its 3D model; StackIcon draws a stackable (gem, glyph, manual,
// material) as inline SVG art, and returns null for anything else (the caller then uses the game's supply icon).
import { useId, useSyncExternalStore, type ReactNode } from 'react'
import type * as THREE from 'three'
import {
  CircleDot, Columns2, Crosshair, Crown, Feather, Footprints, Gem, Hammer, Hand, HardHat, Shell, Shield, ShieldHalf, Shirt, Slash, Sun, Sword,
  WandSparkles, type LucideIcon,
} from 'lucide-react'
import { BASE_BY_ID, GEM_KINDS, INVOCATION_BY_ID, MANUAL_BY_ID, MATERIAL_IDS, RARITY_COLORS, RITE_BY_ID, type ItemInstance } from '@/game/items'
import { gearArt, stackArt, type ArtRef } from './art'
import './armory-visual.css'

// ---------- gear thumbnails ----------
// One shared offscreen WebGL renderer draws every thumbnail, one per animation frame, and the result is kept as a PNG data URL in a
// module cache keyed by unique id + base id + rarity (those three decide the model key and the look). Tiles subscribe to their key; a tile
// that unmounts before its turn drops its request. While a picture is on its way the tile holds a soft rarity glow; the base's lucide icon is
// only for a tile that will never get one (no model, or WebGL missing).
const ICONS: Record<string, LucideIcon> = {
  CircleDot, Columns2, Crosshair, Crown, Feather, Footprints, Gem, Hammer, Hand, HardHat, Shell, Shield, ShieldHalf, Shirt, Slash, Sun, Sword,
  WandSparkles,
}
type Shape = Pick<ItemInstance, 'baseId' | 'uniqueId' | 'rarity'>
type Lib = { T: typeof THREE; gv: typeof import('@/game/gear-visual') }
type Stage = {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  pivot: THREE.Group
  rim: THREE.DirectionalLight
}
const THUMB_PX = 176
const cache = new Map<string, string>() // '' = nothing to show (no model, or WebGL unavailable): keep the lucide icon
const listeners = new Map<string, Set<() => void>>()
const pending = new Map<string, { shape: Shape; at: number }>()
let lib: Lib | undefined,
  stage: Stage | undefined,
  setup: Promise<void> | undefined,
  raf = 0

function finish(key: string, url: string) {
  cache.set(key, url)
  pending.delete(key)
  for (const cb of listeners.get(key) ?? []) cb()
}

async function build() {
  const [T, gv, { RoomEnvironment }] = await Promise.all([
    import('three'),
    import('@/game/gear-visual'),
    import('three/addons/environments/RoomEnvironment.js'),
  ])
  lib = { T, gv }
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(1)
  renderer.setSize(THUMB_PX, THUMB_PX, false)
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  renderer.domElement.addEventListener('webglcontextlost', () => {
    stage = setup = undefined // the next thumbnail builds a fresh renderer
  })
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(30, 1, 0.1, 20),
    pivot = new T.Group(),
    key = new T.DirectionalLight(0xffe2b8, 2.9),
    rim = new T.DirectionalLight(0x9fe8ff, 2.2),
    fill = new T.HemisphereLight(0xd9f2ea, 0x3b352c, 1.3),
    pm = new T.PMREMGenerator(renderer)
  key.position.set(2.6, 3.4, 3.6)
  rim.position.set(-3.2, 1.8, -2.8)
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.5
  pm.dispose()
  scene.add(key, rim, fill, pivot)
  camera.position.set(0, 0.28, 2.75)
  camera.lookAt(0, 0, 0)
  stage = { renderer, scene, camera, pivot, rim }
}

// Render one thumbnail; 'loading' while its forged model is still on the way.
function shoot(s: Stage, shape: Shape): string {
  const g = lib!.gv.itemThumbGroup(shape)
  if (g === 'loading') return 'loading'
  if (!g.children.length) return ''
  s.pivot.add(g)
  s.pivot.rotation.y = 0.5
  s.rim.color.set(RARITY_COLORS[shape.rarity].beam).lerp(new lib!.T.Color(0xbfeaff), 0.45)
  s.renderer.render(s.scene, s.camera)
  const url = s.renderer.domElement.toDataURL('image/png')
  s.pivot.remove(g)
  return url
}

function tick() {
  raf = 0
  if (!stage) {
    setup ??= build()
    setup.then(
      () => schedule(),
      () => {
        setup = undefined
        for (const key of [...pending.keys()]) finish(key, '') // no WebGL: every tile keeps its lucide icon
      },
    )
    return
  }
  const now = performance.now()
  for (const [key, e] of pending) {
    if (e.at > now) continue
    let url = ''
    try {
      url = shoot(stage, e.shape)
    } catch {
      url = ''
    }
    if (url === 'loading') {
      pending.delete(key)
      pending.set(key, { ...e, at: now + 120 })
    } else finish(key, url)
    break // one per frame
  }
  if (pending.size) schedule()
}
function schedule() {
  if (!raf && pending.size) raf = requestAnimationFrame(tick)
}

function watch(key: string, shape: Shape, cb: () => void) {
  if (cache.has(key)) return () => {}
  let set = listeners.get(key)
  if (!set) listeners.set(key, (set = new Set()))
  set.add(cb)
  if (!pending.has(key)) pending.set(key, { shape, at: 0 })
  schedule()
  return () => {
    set.delete(cb)
    if (!set.size) {
      listeners.delete(key)
      pending.delete(key)
    }
  }
}

// Painted art (public/armory2) when the manifest has it, else the 3D snapshot / lucide fallback below. 256 px twin up to 128 px, the 512 px hero above.
function Painted({ art, size, base, id }: { art: ArtRef; size: number; base?: string; id?: string }) {
  const src = size > 128 && art.hero ? art.hero : art.src
  return (
    <span className="av-icon painted" style={{ width: size, height: size }} data-base={base} data-id={id} data-art={art.name}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a static matted webp from /public, nothing for next/image to optimise */}
      <img src={src} width={size} height={size} alt="" draggable={false} decoding="async" />
    </span>
  )
}

function SnapshotIcon({ item, size }: { item: ItemInstance; size: number }) {
  const { baseId, uniqueId, rarity } = item,
    key = `${uniqueId ?? ''}|${baseId}|${rarity}`,
    url = useSyncExternalStore((cb) => watch(key, { baseId, uniqueId, rarity }, cb), () => cache.get(key), () => undefined),
    Icon = ICONS[BASE_BY_ID[baseId]?.icon] ?? Gem
  return (
    <span className="av-icon" style={{ width: size, height: size }} data-base={baseId}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a generated data URL, nothing for next/image to optimise
        <img src={url} width={size} height={size} alt="" draggable={false} />
      ) : url === '' ? (
        <Icon style={{ width: '58%', height: '58%', color: RARITY_COLORS[rarity].hex, opacity: 0.85 }} />
      ) : (
        <i className="av-wait" style={{ color: RARITY_COLORS[rarity].hex }} aria-hidden />
      )}
    </span>
  )
}

export function ItemIcon({ item, size = 56 }: { item: ItemInstance; size?: number }) {
  const art = gearArt(item)
  return art ? <Painted art={art} size={size} base={item.baseId} /> : <SnapshotIcon item={item} size={size} />
}

// ---------- stackable art (SVG, viewBox 64) ----------
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const mix = (a: string, b: string, t: number) => {
  const x = hex(a),
    y = hex(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}
const lit = (c: string, t: number) => mix(c, '#ffffff', t)
const shade = (c: string, t: number) => mix(c, '#000000', t)
const hash = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)
const fmt = (n: number) => n.toFixed(1)

const KIND_COLOR: Record<string, string> = {
  jade: '#3fbf7a', pearl: '#eeeae0', amber: '#f0902a', obsidian: '#3b2f57', coral: '#ec5b7d', larimar: '#5fc8f0', guanin: '#f3c94f',
}
const GEM_RE = /^gem_([a-z]+)_([1-5])$/
const MANUAL_COLOR: Record<string, string> = {
  weapons: '#c9ced6', offensive: '#e2573b', defensive: '#4a9ad8', utility: '#e0c24a', mobility: '#4cc7a0', resource: '#a07cd8',
}
const MANUAL_MARK: Record<string, string> = {
  weapons: 'M26 38 L38 24 M34 24 H38 V28',
  offensive: 'M32 23 L39 37 H25 Z',
  defensive: 'M32 23 L39 26 V32 Q39 37 32 40 Q25 37 25 32 V26 Z',
  utility: 'M32 24 a7 7 0 1 0 0.1 0 M32 28 v6',
  mobility: 'M24 34 Q28 26 32 32 T40 30',
  resource: 'M32 22 Q40 31 38 35 A6.5 6.5 0 0 1 26 35 Q24 31 32 22 Z',
}
const ORBS: Record<string, [string, string]> = {
  orb_transmute: ['#4aa3e8', 'M23 29 h15 l-4 -4 M23 29 h0 M41 36 h-15 l4 4'],
  orb_augment: ['#5bd0a0', 'M32 23 v18 M23 32 h18'],
  orb_alchemy: ['#e0b13a', 'M32 23 L42 40 H22 Z M26 34 H38'],
  orb_regal: ['#8f5bd8', 'M23 39 L24 26 L29 33 L32 24 L35 33 L40 26 L41 39 Z'],
  orb_exalt: ['#f1dc8a', 'M32 22 L35 29 L42 30 L37 35 L38 42 L32 38 L26 42 L27 35 L22 30 L29 29 Z'],
  orb_chaos: ['#b02a3a', 'M32 32 m0 0 q6 -9 11 -1 q4 9 -8 11 q-14 1 -14 -11 q1 -13 16 -12'],
  orb_annul: ['#9aa3ad', 'M24 24 L40 40 M40 24 L24 40'],
  orb_scour: ['#d3dde4', 'M25 41 L29 23 M32 41 V23 M39 41 L35 23'],
  orb_ancestral: ['#ff3dbd', 'M32 24 a8 8 0 1 0 0.1 0 M32 29 a3 3 0 1 0 0.1 0'],
  orb_divine: ['#7fd8e8', 'M40 28 a9 9 0 1 0 1 8 M41 22 v7 h-7'],
}
const SPIRAL = (() => {
  let d = ''
  for (let a = 0; a <= 3.4 * Math.PI; a += 0.25) {
    const r = 2 + a * 1.5
    d += `${d ? 'L' : 'M'}${fmt(32 + Math.cos(a) * r)} ${fmt(32 + Math.sin(a) * r)}`
  }
  return d
})()

const Defs = ({ u, id, c, d = 0.5 }: { u: string; id: string; c: string; d?: number }) => (
  <radialGradient id={`${u}${id}`} cx="38%" cy="32%" r="80%">
    <stop offset="0" stopColor={lit(c, 0.4)} />
    <stop offset="0.55" stopColor={c} />
    <stop offset="1" stopColor={shade(c, d)} />
  </radialGradient>
)

type P = [number, number]
function GemArt({ kind, grade, u }: { kind: string; grade: number; u: string }) {
  const c = KIND_COLOR[kind] ?? '#9aa',
    edge = kind === 'obsidian' ? '#b69cff' : lit(c, 0.5),
    pips = Array.from({ length: grade }, (_, i) => 32 + (i - (grade - 1) / 2) * 5.2)
  const A: P = [20, 17], B: P = [44, 17], L: P = [9, 28], M1: P = [23, 28], M2: P = [41, 28], R: P = [55, 28], C: P = [32, 53]
  const facets: [P[], number][] =
    grade === 1
      ? [[[L, A, B, R], 0.22], [[L, R, C], -0.2]]
      : [
          [[L, A, M1], 0.02], [[A, B, M2, M1], 0.4], [[B, R, M2], -0.08],
          ...((grade >= 3 ? [[[L, M1, C], -0.08], [[M1, M2, C], -0.3], [[M2, R, C], -0.42]] : [[[L, R, C], -0.25]]) as [P[], number][]),
        ]
  return (
    <>
      <defs>
        <radialGradient id={`${u}g`}>
          <stop offset="0" stopColor={c} stopOpacity="0.5" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </radialGradient>
      </defs>
      {grade >= 2 && <circle cx="32" cy="33" r={22 + grade * 1.6} fill={`url(#${u}g)`} opacity={0.25 + 0.12 * grade} />}
      {kind === 'pearl' ? (
        <>
          <Defs u={u} id="p" c="#e9e4d8" d={0.4} />
          <circle cx="32" cy="33" r="17" fill={`url(#${u}p)`} stroke="#cfc7b4" strokeWidth="0.8" />
          <ellipse cx="26" cy="26" rx="5" ry="3" fill="#fff" opacity="0.75" transform="rotate(-30 26 26)" />
          {grade >= 3 && <circle cx="38" cy="40" r="3" fill="#cfe9f5" opacity="0.5" />}
          {grade >= 5 && <circle cx="32" cy="33" r="17" fill="none" stroke="#aee3ff" strokeWidth="1.2" opacity="0.7" />}
        </>
      ) : (
        <>
          {facets.map(([pts, t], i) => (
            <polygon
              key={i}
              points={pts.map((p) => p.join(',')).join(' ')}
              fill={t >= 0 ? lit(c, t) : shade(c, -t)}
              stroke={edge}
              strokeWidth="0.7"
              strokeLinejoin="round"
              strokeOpacity="0.7"
            />
          ))}
          {grade >= 4 && <path d={`M${A} L${M2} M${B} L${M1}`} stroke="#fff" strokeOpacity="0.35" strokeWidth="0.6" />}
          {grade >= 3 && <ellipse cx="32" cy="23" rx={3 + grade} ry="2" fill="#fff" opacity={0.12 * grade} />}
          {grade >= 5 && <path d="M25 20 l1.2 4 4 1.2 -4 1.2 -1.2 4 -1.2 -4 -4 -1.2 4 -1.2 Z" fill="#fff" opacity="0.9" />}
        </>
      )}
      {pips.map((x) => (
        <circle key={x} cx={x} cy="59.5" r="1.7" fill={lit(c, 0.45)} stroke={shade(c, 0.5)} strokeWidth="0.5" />
      ))}
    </>
  )
}

function RiteArt({ id, u }: { id: string; u: string }) {
  const c = ['#d09050', '#d27b3f', '#c28a45', '#cfa05a'][hash(id) % 4],
    tier = RITE_BY_ID[id]?.tier ?? 1
  return (
    <>
      <Defs u={u} id="r" c={c} d={0.55} />
      <circle cx="32" cy="32" r="24" fill={`url(#${u}r)`} stroke={shade(c, 0.6)} strokeWidth="1.2" />
      <circle cx="32" cy="32" r="20.5" fill="none" stroke={shade(c, 0.4)} strokeWidth="0.8" strokeDasharray="2 3" />
      <path d={SPIRAL} fill="none" stroke={lit(c, 0.5)} strokeWidth="1.4" strokeLinecap="round" transform="translate(0.9 0.9)" opacity="0.7" />
      <path d={SPIRAL} fill="none" stroke="#2b1708" strokeWidth="2.2" strokeLinecap="round" transform={`rotate(${(hash(id) % 6) * 60} 32 32)`} />
      {Array.from({ length: Math.min(tier, 4) }, (_, i) => (
        <circle key={i} cx={32 + (i - (Math.min(tier, 4) - 1) / 2) * 5} cy="53.5" r="1.7" fill="#2b1708" />
      ))}
    </>
  )
}

function InvocationArt({ id, u }: { id: string; u: string }) {
  const h = hash(id),
    c = ['#6f9bc2', '#5f8fb0', '#7aa5b8', '#6c86c8'][h % 4],
    tier = INVOCATION_BY_ID[id]?.tier ?? 1,
    rays = 8 + (h % 3) * 2
  return (
    <>
      <Defs u={u} id="i" c={c} d={0.55} />
      <rect x="9" y="9" width="46" height="46" rx="8" fill={`url(#${u}i)`} stroke={shade(c, 0.6)} strokeWidth="1.2" />
      <rect x="13" y="13" width="38" height="38" rx="5" fill="none" stroke={shade(c, 0.35)} strokeWidth="0.8" strokeDasharray="2 3" />
      <g transform="translate(0.8 0.8)" stroke={lit(c, 0.55)} fill="none" strokeWidth="1.2" opacity="0.7">
        <circle cx="32" cy="32" r="7.5" />
      </g>
      <g stroke="#0f2233" strokeWidth="2" strokeLinecap="round" fill="none">
        <circle cx="32" cy="32" r="7.5" />
        {Array.from({ length: rays }, (_, i) => {
          const a = (i / rays) * Math.PI * 2
          return <path key={i} d={`M${fmt(32 + Math.cos(a) * 11)} ${fmt(32 + Math.sin(a) * 11)} L${fmt(32 + Math.cos(a) * 16)} ${fmt(32 + Math.sin(a) * 16)}`} />
        })}
        <path d="M28.5 30 h0.1 M35.5 30 h0.1" strokeWidth="2.6" />
        <path d={h % 2 ? 'M28.5 35 Q32 38 35.5 35' : 'M29 35.5 H35'} strokeWidth="1.6" />
      </g>
      {Array.from({ length: Math.min(tier, 4) }, (_, i) => (
        <circle key={i} cx={32 + (i - (Math.min(tier, 4) - 1) / 2) * 5} cy="49" r="1.5" fill="#0f2233" />
      ))}
    </>
  )
}

function ManualArt({ id, u }: { id: string; u: string }) {
  const cat = MANUAL_BY_ID[id]?.category ?? 'utility',
    col = MANUAL_COLOR[cat] ?? '#e0c24a'
  return (
    <>
      <Defs u={u} id="m" c="#d2b078" d={0.35} />
      <rect x="13" y="8" width="38" height="48" rx="3" fill={`url(#${u}m)`} stroke="#5e4220" strokeWidth="1.2" />
      <rect x="10" y="8" width="7" height="48" rx="3" fill="#6b4a26" stroke="#3f2a14" strokeWidth="1" />
      {[16, 22, 46, 51].map((y, i) => (
        <path key={y} d={`M21 ${y} h${24 - i * 3}`} stroke="#8a6a3c" strokeWidth="0.8" opacity="0.7" />
      ))}
      <path d="M10 18 h-3 M10 46 h-3" stroke="#3f2a14" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="32" cy="31" r="10" fill={shade(col, 0.15)} stroke={shade(col, 0.55)} strokeWidth="1" />
      <path d={MANUAL_MARK[cat]} fill="none" stroke={lit(col, 0.8)} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </>
  )
}

function MaterialArt({ id, u }: { id: string; u: string }): ReactNode {
  const orb = ORBS[id]
  if (orb) {
    const [c, mark] = orb
    return (
      <>
        <Defs u={u} id="o" c={c} d={0.6} />
        <circle cx="32" cy="32" r="22" fill={`url(#${u}o)`} stroke={shade(c, 0.5)} strokeWidth="1.2" />
        <ellipse cx="25" cy="22" rx="7" ry="3.5" fill="#fff" opacity="0.4" transform="rotate(-30 25 22)" />
        <path d={mark} fill={id === 'orb_exalt' || id === 'orb_regal' ? lit(c, 0.7) : 'none'} stroke={id === 'orb_scour' ? '#46606e' : '#fff'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    )
  }
  switch (id) {
    case 'tidestone':
      return (
        <>
          <Defs u={u} id="t" c="#2f9ea8" d={0.65} />
          <path d="M12 38 Q10 23 25 17 Q41 10 52 24 Q58 36 46 47 Q33 56 19 49 Z" fill={`url(#${u}t)`} stroke="#0f4a52" strokeWidth="1.2" />
          <path d="M18 34 q5 -5 10 0 t10 0 t8 -2 M20 42 q5 -4 9 0 t9 0" fill="none" stroke="#bff4f0" strokeWidth="1.4" strokeLinecap="round" opacity="0.8" />
        </>
      )
    case 'sigil_shard':
      return (
        <>
          <Defs u={u} id="s" c="#8a63d6" d={0.6} />
          <path d="M32 7 L47 30 L32 57 L17 30 Z" fill={`url(#${u}s)`} stroke="#3a2670" strokeWidth="1.2" />
          <path d="M32 7 V57 M17 30 H47" stroke="#d9c6ff" strokeWidth="0.7" opacity="0.5" />
          <path d="M27 31 h10 M32 25 v12" stroke="#f3e6a8" strokeWidth="2" strokeLinecap="round" />
        </>
      )
    case 'ember_shard':
      return (
        <>
          <Defs u={u} id="e" c="#f97316" d={0.65} />
          <circle cx="32" cy="34" r="24" fill="#ff8a30" opacity="0.18" />
          <path d="M22 8 L45 24 L39 57 L16 38 Z" fill={`url(#${u}e)`} stroke="#7c2d0a" strokeWidth="1.2" />
          <path d="M22 8 L32 38 L39 57 M45 24 L32 38 L16 38" fill="none" stroke="#ffd9a0" strokeWidth="0.8" opacity="0.6" />
        </>
      )
    case 'prism':
      return (
        <>
          <Defs u={u} id="p" c="#7fd8ea" d={0.5} />
          <path d="M4 40 H22" stroke="#fff" strokeWidth="2" opacity="0.8" />
          <path d="M32 9 L53 51 H11 Z" fill={`url(#${u}p)`} fillOpacity="0.85" stroke="#2c6f80" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M32 9 L28 51" stroke="#fff" strokeOpacity="0.5" strokeWidth="0.8" />
          {['#ff6b6b', '#ffd24c', '#5fe08a', '#5fb8ff'].map((col, i) => (
            <path key={col} d={`M42 ${34 + i * 3} L${60} ${28 + i * 6}`} stroke={col} strokeWidth="1.6" strokeLinecap="round" />
          ))}
        </>
      )
    case 'essence':
      return (
        <>
          <Defs u={u} id="x" c="#4fe0bd" d={0.6} />
          <path d="M32 7 C32 7 15 28 15 39 A17 17 0 0 0 49 39 C49 28 32 7 32 7 Z" fill={`url(#${u}x)`} stroke="#12665b" strokeWidth="1.2" />
          <path d="M23 39 q3 9 10 9" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
          <path d="M32 22 q-5 8 0 14 q5 6 0 12" fill="none" stroke="#e8fff9" strokeWidth="1.3" opacity="0.6" />
        </>
      )
    case 'whetstone':
      return (
        <>
          <Defs u={u} id="w" c="#9a8a74" d={0.5} />
          <path d="M8 40 L40 17 L56 28 L24 51 Z" fill={`url(#${u}w)`} stroke="#4a3f30" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M8 40 L24 51 V56 L8 45 Z" fill="#6f6252" stroke="#4a3f30" strokeWidth="1" />
          <path d="M24 51 L56 28 V33 L24 56 Z" fill="#7c6e5a" stroke="#4a3f30" strokeWidth="1" />
          <path d="M18 38 L38 24 M24 43 L44 29 M30 47 L50 32" stroke="#4a3f30" strokeWidth="0.8" opacity="0.6" />
        </>
      )
    case 'mw_coral':
      return (
        <>
          <circle cx="32" cy="32" r="23" fill="#ff6f7d" opacity="0.12" />
          <path d="M32 56 V30 M32 42 L19 29 M32 35 L45 20 M19 29 L15 17 M45 20 L49 11 M19 29 L26 15 M45 20 L39 11" fill="none" stroke="#7a1f33" strokeWidth="7" strokeLinecap="round" />
          <path d="M32 56 V30 M32 42 L19 29 M32 35 L45 20 M19 29 L15 17 M45 20 L49 11 M19 29 L26 15 M45 20 L39 11" fill="none" stroke="#ff6f7d" strokeWidth="4.6" strokeLinecap="round" />
          {[[15, 17], [49, 11], [26, 15], [39, 11]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.2" fill="#ffd0d6" />)}
        </>
      )
    case 'mw_guanin':
      return (
        <>
          <Defs u={u} id="g" c="#f3c94f" d={0.55} />
          <path d="M10 42 L17 24 H47 L54 42 Z" fill={`url(#${u}g)`} stroke="#7a5518" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M10 42 H54 V49 H10 Z" fill="#b8862b" stroke="#7a5518" strokeWidth="1.2" />
          <circle cx="32" cy="33" r="4" fill="none" stroke="#7a5518" strokeWidth="1.4" />
          <path d="M32 26 v-3 M32 40 v3 M25 33 h-3 M39 33 h3" stroke="#7a5518" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )
    case 'mw_sunstone':
      return (
        <>
          <Defs u={u} id="u" c="#f59a22" d={0.6} />
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i / 12) * Math.PI * 2
            return <path key={i} d={`M${fmt(32 + Math.cos(a) * 17)} ${fmt(32 + Math.sin(a) * 17)} L${fmt(32 + Math.cos(a) * 25)} ${fmt(32 + Math.sin(a) * 25)}`} stroke="#ffd36e" strokeWidth="2.4" strokeLinecap="round" />
          })}
          <circle cx="32" cy="32" r="15" fill={`url(#${u}u)`} stroke="#8a4a08" strokeWidth="1.2" />
          <circle cx="32" cy="32" r="6" fill="#fff4c9" opacity="0.85" />
        </>
      )
    default:
      return null
  }
}

export function hasStackArt(id: string): boolean {
  if (stackArt(id)) return true // painted: gems, materials, orbs and supplies
  const m = GEM_RE.exec(id)
  if (m) return (GEM_KINDS as readonly string[]).includes(m[1])
  return id.startsWith('glyph_r_') || id.startsWith('glyph_i_') || id.startsWith('manual_') || (MATERIAL_IDS as readonly string[]).includes(id)
}

export function StackIcon({ id, size = 56 }: { id: string; size?: number }) {
  const u = useId().replace(/\W/g, '')
  if (!hasStackArt(id)) return null
  const painted = stackArt(id)
  if (painted) return <Painted art={painted} size={size} id={id} />
  const gem = GEM_RE.exec(id)
  let art: ReactNode
  if (gem) art = <GemArt kind={gem[1]} grade={+gem[2]} u={u} />
  else if (id.startsWith('glyph_r_')) art = <RiteArt id={id} u={u} />
  else if (id.startsWith('glyph_i_')) art = <InvocationArt id={id} u={u} />
  else if (id.startsWith('manual_')) art = <ManualArt id={id} u={u} />
  else art = <MaterialArt id={id} u={u} />
  return (
    <svg className="av-icon" width={size} height={size} viewBox="0 0 64 64" role="img" aria-hidden="true" data-id={id}>
      {art}
    </svg>
  )
}
