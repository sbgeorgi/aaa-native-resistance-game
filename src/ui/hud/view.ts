// What the HUD and the Atlas draw from the sim, as plain data (checked in tools/ui-depth-check.cjs)
import { items } from '@/game/catalog'
import type { Mob } from '@/game/combat'
import type { Journey } from '@/game/journey'
import { header } from '@/game/places'
import { xpToNext } from '@/game/progression'
import type { Pin, PinKind } from '@/game/living'
import type { SlotView } from '@/game/satchel'
import type { Simulation } from '@/game/simulation'
import { wildSites } from '@/game/wilds'
import { angle, delta, dist, type Point } from '@/game/world'

export const GROUPS = { wild: 'Places', chest: 'Chests', event: 'Events', spring: 'Springs', sea: 'Under sea', trial: 'Sea trials', loot: 'Loot', quest: 'Side quests' } as const
export type PinGroup = keyof typeof GROUPS
const GROUP: Record<PinKind, PinGroup> = {
  camp: 'wild', stronghold: 'wild', cache: 'wild', grove: 'wild', hunt: 'wild', patrol: 'wild', hamlet: 'wild', rift: 'wild',
  chest: 'chest', hoard: 'chest', spring: 'spring', event: 'event', hunter: 'event', lair: 'event', loot: 'loot',
  reef: 'sea', wreck: 'sea', ruin: 'sea', seacave: 'sea', pearl: 'sea', trial: 'trial', quest: 'quest',
}
export const pinGroup = (kind: PinKind) => GROUP[kind]
/** Shape and colour by group, hoards and hunters told apart by their own shape */
export const pinClass = (p: Pin) => `mark g-${GROUP[p.kind]} k-${p.kind} ${p.state}`

/** The four keys. Until the satchel draws its own view, the bar is j.bar counted against the pack */
export function barView(sim: Simulation): SlotView[] {
  const view = sim.satchel.view
  if (view.length) return view
  return [0, 1, 2, 3].map((k) => {
    const id = sim.j.bar[k] ?? '', n = id ? (sim.j.inventory[id] ?? 0) : 0
    return { id, name: items[id]?.name ?? '', n, left: 0, of: 0, usable: n > 0 }
  })
}

const temples = new Set(Array.from({ length: 8 }, (_, k) => header(k)))
/** A banner's second line. A temple's name is already on the map label, so it is dropped (''); a line still queued from another
 * temple is stale and not shown at all (undefined). `here` is the temple the hero is in, '' above ground */
export const bannerSub = (sub: string, here: string) => (!temples.has(sub) ? sub : sub === here ? '' : undefined)

/** Foe and folk plates that would print over one another step up, the lowest on screen first. Returns the px to lift each by.
 * Drop and event plates (coloured) keep their place. shortcut: widths are estimated from the text, measure the nodes if names still touch */
export function liftPlates(labels: { x: number; y: number; name: string; tags?: string; level?: number; danger?: boolean; color?: string; tell?: object }[], W: number, H: number) {
  const lift = labels.map(() => 0), held: { l: number; r: number; t: number; b: number }[] = []
  for (const k of labels.map((_, k) => k).sort((a, b) => labels[b].y - labels[a].y)) {
    const v = labels[k]
    if (v.color) continue
    const w = Math.max((v.name.length + (v.level === undefined ? 0 : 3)) * 7, (v.tags?.length ?? 0) * 6.5, v.danger ? 70 : 0),
      h = 16 + (v.tags ? 16 : 0) + (v.danger ? 9 : 0) + (v.tell ? 27 : 0),
      l = v.x * W - w / 2, r = l + w
    let b = v.y * H
    for (let hit; (hit = held.find((o) => l < o.r && r > o.l && b - h < o.b && b > o.t)); ) b = hit.t - 2
    held.push({ l, r, t: b - h, b })
    lift[k] = v.y * H - b
  }
  return lift
}

export const feedLines = (sim: Simulation) => sim.life.feed.filter((l) => sim.time - l.t < 6).slice(-4)

/** Markers within the compass arc, the nearest six. `at` is percent from the middle, the needle's own scale */
export function compassPins(pins: Pin[], from: Point & { yaw: number }) {
  return pins
    .filter((p) => p.state !== 'spent')
    .map((pin) => ({ pin, at: delta(from.yaw, angle(from, pin)) * 38, d: dist(from, pin) }))
    .filter((v) => Math.abs(v.at) <= 46)
    .sort((a, b) => a.d - b.d)
    .slice(0, 6)
}

/** An island's places for the Atlas: the board's pins plus the wild sites they do not carry */
export function places(sim: Simulation, site: number): Pin[] {
  const pins = sim.life.pins(Infinity, site), held = new Set(pins.map((p) => p.id))
  for (const w of wildSites(site)) {
    if (held.has(w.id)) continue
    const state = sim.wilds.state(w.id)
    pins.push({ id: w.id, x: w.x, z: w.z, site, kind: w.kind, label: w.name, state: state === 'active' ? 'live' : state })
  }
  return pins
}

// ---------- the painted HUD ----------

/** public/ui/skills, one painting per action */
export const skillArt = (name: string) => `/ui/skills/${name}.webp`
export const CHARM_ART: Record<string, string> = {
  fire_gourd: 'flare', thunder_conch: 'conch', storm_glass: 'bolt', glass_ward: 'ward', smoke_bundle: 'whirl',
  snare_vine: 'chain', caiman_whistle: 'claws', breath_pearl: 'maw', tonic: 'spirit',
}
/** One painting per weapon school, catalog order */
export const SCHOOL_ART: Record<string, string> = {
  Spirit: 'surge', Melee: 'club', Reach: 'spear', Ranged: 'arrow', Stealth: 'blade', Sun: 'dusk', Guard: 'clash',
}

/** Timed effects on the hero, as chips. A dodge's own blink of a shield is left out */
export function buffsOf(sim: Simulation) {
  const c = sim.combat, t = sim.time
  const out = c.procState.buffs.map((b) => ({ id: b.effect as string, ...BUFF_ART[b.effect], left: b.until - t }))
  if (c.boon) out.push({ id: 'boon', name: c.boon.name, art: 'sun', left: c.boon.until - t })
  if (c.shield > 1.5) out.push({ id: 'shield', name: 'Sun shield', art: 'aegis', left: c.shield })
  if (c.vision > 0) out.push({ id: 'vision', name: 'Spirit vision', art: 'eye', left: c.vision })
  return out.filter((b) => b.left > 0)
}
const BUFF_ART = {
  haste: { name: 'Haste', art: 'stride' }, fury: { name: 'Fury', art: 'sunder' },
  focus: { name: 'Focus', art: 'spirit' }, ward: { name: 'Ward', art: 'ward' },
}

/** The foe the top bar belongs to: the nearest living boss or named unique within 45 m */
export function bossOf(mobs: readonly Mob[], from: Point) {
  let best: Mob | undefined, near = 45
  for (const m of mobs) {
    if (m.hp <= 0 || !(m.boss || m.unique)) continue
    const d = dist(from, m)
    if (d < near) [best, near] = [m, d]
  }
  return best
}
/** Where combat.ts turns a boss to its next phase, as shares of its life */
export const phaseTicks = (m: { boss: boolean; max: number; script?: unknown }) => (m.script ? [2 / 3, 1 / 3] : m.boss ? (m.max > 610 ? [0.56, 0.22] : [0.56]) : [])

export const xpShare = (j: { xp: number; level: number }) => {
  const need = xpToNext(j.level)
  return Number.isFinite(need) ? Math.min(1, j.xp / need) : 1
}

// Gear the hero has not yet looked at in the bag. Session only: what is carried at first sight counts as seen
const looked = new WeakMap<Journey, Set<string>>()
export const sawGear = (j: Journey) => void looked.set(j, new Set(j.stash.map((it) => it.uid)))
export function newGear(j: Journey) {
  if (!looked.has(j)) sawGear(j)
  const seen = looked.get(j)!
  return j.stash.filter((it) => !seen.has(it.uid)).length
}
