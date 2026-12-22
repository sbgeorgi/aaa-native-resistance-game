// Pure UI rules (0.16 R7): key hints, rebinding checks, one-shot tips and labels. No React, so tools/ui-depth-check.cjs runs them.
import { foesOfTheFleet, keyLabel, wildlife, type Action, type Settings } from './catalog'
import { courtFlags, freeFlags } from './journey'
import { ECHOES, SONGS } from './places'
import { EXTENT, islands, mains } from './world'
import { ZONE_KEYS } from './zones'

type Binds = Settings['binds']
export const moveHint = (b: Binds) => [b.forward, b.left, b.back, b.right].map(keyLabel).join(' ')
export const zoneHint = () => Object.values(ZONE_KEYS).map((k) => k.toUpperCase()).join(' ')
export const isAdvance = (b: Binds, key: string) => key === ' ' || key === 'Enter' || key.toLowerCase() === b.interact
export const zoomHint = (coarse: boolean) => (coarse ? 'Drag to pan · Pinch to zoom' : 'Drag to pan · Scroll to zoom')
// Most units one press in the market or storage can move: what the purse buys or the pile holds (barter spends two a unit).
export const tradeMax = (have: number, per: number) => Math.max(0, Math.min(99, Math.floor(have / per) || 0))

// Why a key cannot be bound to `held`, or null. The zone keys are fixed.
const OK = /^[a-z0-9 ,./;'[\]\\\-=`]$|^shift$|^tab$/
export function bindProblem(binds: Binds, held: Action, key: string): string | null {
  if (!OK.test(key)) return 'Choose a letter, digit, punctuation, Tab, Space, or Shift.'
  if (Object.values(ZONE_KEYS).includes(key)) return 'This key aims a combat zone.'
  if (Object.entries(binds).some(([id, n]) => n === key && id !== held)) return 'This key is already assigned.'
  return null
}

// Discovery totals come from the data (Skerries are unnamed sea rocks and are not counted)
export const NAMED_ISLES = islands.filter((s) => s.name !== 'Skerry').length
export const totals = {
  islands: NAMED_ISLES,
  wildlife: wildlife.length,
  courts: courtFlags.length,
  watches: freeFlags.length * 2,
  cargo: NAMED_ISLES - mains.length,
  echoes: ECHOES,
  songs: SONGS,
  bounties: foesOfTheFleet.length,
  chambers: mains.length,
  zemi: mains.length * 2,
}
export const UNITY_GOAL = 70
// The Playtest Lab link and the build name are for the dev build only
export const devChrome = (env: string | undefined) => env !== 'production'
export const loadStage = (p: number) =>
  p < 0.055 ? 'Starting the renderer' : p < 0.74 ? 'Loading models and textures' : p < 0.9 ? 'Building the islands' : 'Final touches'
export const scaleLabel = (zoom: number) => `${Math.round((250 * EXTENT) / 2700 / zoom)} m` // the bar was drawn for 250 m on a 2700 m chart
export const unityLabel = (n: number) => `${Math.floor(n)} / ${UNITY_GOAL}`
// Seeds the Camera motion default on a first run only (no saved settings yet)
export const firstRunMotion = (reduce: boolean) => !reduce

// A main island opens when you free it or wake its court; an outer isle when you have landed on it once
export function travelReason(site: number, seen: boolean, freed: boolean, court: boolean) {
  if (site >= 8) return seen ? '' : 'Sail here once first.'
  return freed || court ? '' : 'Free this island or awaken its court first.'
}

// Shipwright button text: tier now/3 -> next, with held/needed counts
export function hullLabel(name: string, tier: number, wood: number, cord: number) {
  if (tier >= 3) return [`${name} · tier 3 of 3`, 'Fully upgraded']
  return [`${name} · tier ${tier} → ${tier + 1}`, wood >= 2 && cord >= 1 ? 'Costs 2 hardwood · 1 cotton cord' : `Need 2 hardwood (have ${wood}) · 1 cotton cord (have ${cord})`]
}
export const vesselLock = ['', 'Free Cayama to unlock', 'Complete Arani’s story to unlock', 'Capture one at sea', 'Free Guaní to unlock']

export type TipView = { hp: number; maxHp: number; food: boolean; shore: boolean; falling: boolean; glideKnown: boolean; busy: boolean }
export function pickTip(v: TipView, seen: readonly string[], key: (a: Action) => string) {
  if (v.busy) return null
  const tips: [string, boolean, string][] = [
    ['eat', v.food && v.hp < v.maxHp * 0.5, `${key('eat')} to eat`],
    ['dive', v.shore, `Press ${key('dive')} in the water to dive, again to rise`],
    ['glide', v.glideKnown && v.falling, `Hold ${key('jump')} while falling to glide`],
  ]
  const t = tips.find(([id, on]) => on && !seen.includes(id))
  return t ? { id: t[0], text: t[2] } : null
}
