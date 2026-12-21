'use client'
// Item art for a square tile (0.19). ItemIcon draws a gear item as a picture of its 3D model; StackIcon shows a stackable (gem, glyph, manual,
// material) as the render of its model, and returns null for anything else (the caller then uses the game's supply icon).
import { useSyncExternalStore } from 'react'
import type * as THREE from 'three'
import {
  CircleDot, Columns2, Crosshair, Crown, Feather, Footprints, Gem, Hammer, Hand, HardHat, Shell, Shield, ShieldHalf, Shirt, Slash, Sun, Sword,
  WandSparkles, type LucideIcon,
} from 'lucide-react'
import { BASE_BY_ID, GEM_KINDS, MATERIAL_IDS, RARITY_COLORS, type ItemInstance } from '@/game/items'
import './armory-visual.css'

// ---------- gear thumbnails ----------
// One shared offscreen WebGL renderer draws every thumbnail, one per animation frame, and the result is kept as a PNG data URL in a
// module cache keyed by unique id + base id + rarity (those three decide the model key and the look). Tiles subscribe to their key; a tile
// that unmounts before its turn drops its request. Until a picture exists, or when WebGL is missing, the tile shows the base's lucide icon.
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

export function ItemIcon({ item, size = 56 }: { item: ItemInstance; size?: number }) {
  const { baseId, uniqueId, rarity } = item,
    key = `${uniqueId ?? ''}|${baseId}|${rarity}`,
    url = useSyncExternalStore((cb) => watch(key, { baseId, uniqueId, rarity }, cb), () => cache.get(key), () => undefined),
    Icon = ICONS[BASE_BY_ID[baseId]?.icon] ?? Gem
  return (
    <span className="av-icon" style={{ width: size, height: size }} data-base={baseId}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a generated data URL, nothing for next/image to optimise
        <img src={url} width={size} height={size} alt="" draggable={false} />
      ) : (
        <Icon style={{ width: '58%', height: '58%', color: RARITY_COLORS[rarity].hex, opacity: 0.85 }} />
      )}
    </span>
  )
}

// ---------- stackable art ----------
// Renders of the Blender models in tools/forge_catalog/stack.py: public/items/icons/<id>.webp, one per stackable (item-models-check.cjs).
const GEM_RE = /^gem_([a-z]+)_([1-5])$/

export function hasStackArt(id: string): boolean {
  const m = GEM_RE.exec(id)
  if (m) return (GEM_KINDS as readonly string[]).includes(m[1])
  return id.startsWith('glyph_r_') || id.startsWith('glyph_i_') || id.startsWith('manual_') || (MATERIAL_IDS as readonly string[]).includes(id)
}

export function StackIcon({ id, size = 56 }: { id: string; size?: number }) {
  if (!hasStackArt(id)) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a 128 px file of a few KB, nothing for next/image to optimise
    <img className="av-icon" src={`/items/icons/${id}.webp`} width={size} height={size} alt="" draggable={false} data-id={id} />
  )
}
