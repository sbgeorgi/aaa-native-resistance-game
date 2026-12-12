import { launchFleet, spawn, towns, type Heading, type Point, type Vessel } from './geography'
import type { Quality } from './vista'

export type Settings = {
  sound: boolean
  volume: number
  camera: 'Shoulder' | 'First person'
  quality: Quality
  sensitivity: number
  invert: boolean
  hints: boolean
}

export const defaults: Settings = {
  sound: false,
  volume: 64,
  camera: 'Shoulder',
  quality: 'Auto',
  sensitivity: 50,
  invert: false,
  hints: true,
}

export type Save = {
  hero: Heading
  life: number
  boat: number
  fleet: Vessel[]
  landed: boolean[]
  restored: boolean[]
  defeated: number[][]
  goal: number
  waypoint?: number
  elapsed: number
  won: boolean
}

export const profile = 'araya.v1'
export const preferences = 'araya.settings'
export function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
export function write(key: string, data: Save | Settings) {
  try {
    localStorage.setItem(key, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

export const newSave = (): Save => ({
  hero: { ...spawn(0), yaw: 0 },
  life: 100,
  boat: -1,
  fleet: launchFleet(),
  restored: towns.map(() => false),
  defeated: towns.map(() => []),
  landed: towns.map(() => false),
  goal: 0,
  elapsed: 0,
  won: false,
})

export const freed = (s: Save, i: number) => s.defeated[i].length === towns[i].raiders.length
export const maxLife = (s: Save) => 100 + s.restored.filter(Boolean).length * 15

export type Marker = {
  id: string
  x: number
  y: number
  kind: 'foe' | 'path' | 'vessel' | 'friend' | 'sun'
  text?: string
  health?: number
  target?: boolean
}
export type Notice = { title: string; detail?: string; type: 'story' | 'news' | 'dialog' }
export type GameEvent = 'pause' | 'map' | 'victory' | 'fallen' | 'camera'
export type Action = 'jump' | 'cast' | 'surge' | 'use' | 'camera'
export type Hud = {
  life: number
  max: number
  energy: number
  hit: number
  yaw: number
  compassTarget: number | null
  prompt: string
  aboard: Vessel['kind'] | null
  swimming: boolean
  note: Notice | null
  objective: string
  detail: string
  markers: Marker[]
  first: boolean
  elapsed: number
  near: number
  focus: boolean
  position: Point
}
