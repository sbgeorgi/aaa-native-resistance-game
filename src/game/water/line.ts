// The deep line: a weighted rope off each harbour with a plate at every few metres. Clear your ears on the way down, touch, come back. No three.js here.
import { deepSites, deepStep } from '../deep-sites'
import { sound } from '../sound'
import type { Prompt } from '../simulation'
import { angle, clamp, dist, ground, mix, place, step, tau, type Point } from '../world'
import type { Waters } from './waters'

export type Descent = {
  site: number; at: Point; t: number
  /** Deepest so far, plates touched, and pressure on the ears: 0 none, 0.5..1.05 clear them, above it hurts */
  low: number; plate: number; ears: number; cleared: number; hurt: number
  /** Resting by the buoy, going down, coming back; metres under the sea now (as the HUD reads it) and m/s downward */
  phase: 'breathe' | 'down' | 'up'; depth: number; vy: number; top: boolean
}
export type DiveDone = { site: number; depth: number; time: number; medal: number; full: boolean; gold: number; t: number }
export const PLATES = [4, 7, 10, 13]
/** Metres where full lungs stop carrying you: below it you fall by yourself */
export const NEUTRAL = 8
export const MEDAL_NAMES = ['', 'Bronze', 'Silver', 'Gold']
type Spot = { at: Point; plates: number[]; par: [number, number, number] }
const spots = new Map<number, Spot | null>()

/** The nearest water off a harbour with the whole line in it, clear of anything that lives or lies on the floor */
function search(site: number): Spot | null {
  const harbour = place(site, 0, 0), floorSites = deepSites(site)
  // where the three ships of the harbour lie at anchor (fleet.ts): a hull over the buoy would fill the view
  const berths = [place(site, 20, -49), place(site, -32, -92), place(site, 77, -113)]
  for (let r = 58; r <= 420; r += 4)
    for (let k = 0; k < 48; k++) {
      // out to sea first (angle 0), then fanning to either side of it
      const a = ((k + 1) >> 1) * (k % 2 ? 1 : -1) * (tau / 48) + 0.42, p = { x: harbour.x + Math.sin(a) * r, z: harbour.z - Math.cos(a) * r }
      if (ground(p) > -13.8 || [0, 1, 2, 3, 4, 5].some((n) => ground(step(p, (n * tau) / 6, 7)) > -13)) continue
      if (berths.some((q) => dist(p, q) < 36)) continue
      if (floorSites.some((q) => dist(p, q) < (q.squad ? 36 : q.r + 5))) continue
      const hard = site * 0.15
      return { at: p, plates: PLATES, par: [13 - hard * 0.5, 16 - hard, 22 - hard] }
    }
  return null
}

export class DeepLine {
  dive: Descent | null = null
  done: DiveDone | null = null
  constructor(private readonly w: Waters) {}
  /** Where the rope hangs and how deep its plates are, in metres (positive), for a site; null where the sea is too shallow */
  spot(site: number): Spot | null {
    if (site < 0 || site >= 8) return null
    let s = spots.get(site)
    if (s === undefined) {
      if (!deepStep(site)) return null // the island is searched a slice a call, never a stall
      spots.set(site, (s = search(site)))
    }
    return s
  }
  /** 0..1.4 share of the sinking speed the diver keeps: sore ears hold him back */
  get sink() {
    const d = this.dive
    return !d || d.ears <= 1.12 ? 1 : 0.08
  }
  get under() {
    return !!this.dive && this.dive.phase !== 'breathe'
  }
  /** The ear pressure that can be cleared; Equalise lets it happen sooner */
  get easy() {
    return this.w.perk('equalise') ? 0.32 : 0.5
  }
  mark(site: number) {
    return this.w.save.lines?.[`line:${site}`]
  }
  prompt(): (Pick<Prompt, 'label' | 'use'> & { d: number }) | null {
    const s = this.w.sim, site = s.location
    if (this.dive) return this.dive.phase === 'breathe' ? { label: 'Leave the line', d: 1.5, use: () => this.stop() } : null
    if (s.below || site >= 8 || s.diving || s.inBattle || this.w.regatta.run || this.w.angling.active) return null
    const spot = this.spot(site)
    if (!spot) return null
    const d = dist(s.j, spot.at), slow = s.sailing && Math.abs(s.sailSpeed) < 2.5
    if (d > (slow ? 12 : 5) || !(slow || s.swimming)) return null
    const mark = this.mark(site)
    return { label: `The deep line · ${Math.round(spot.plates[spot.plates.length - 1])} m${mark?.medal ? ` · ${MEDAL_NAMES[mark.medal]}` : ''}`, d: Math.min(d, 2), use: () => this.begin(site) }
  }
  /** Where the diver waits: beside the rope, the rope ahead and to one side so it stays in sight */
  private station(spot: Spot, site: number) {
    const out = angle(place(site, 0, 0), spot.at)
    return step(step(spot.at, out + Math.PI, 0.9), out + Math.PI / 2, 1.1)
  }
  begin(site: number): boolean {
    const s = this.w.sim, spot = this.spot(site)
    if (!spot || this.dive || s.below || s.inBattle) return false
    this.w.angling.stop()
    this.w.regatta.quit()
    if (s.sailing) s.leave()
    const at = this.station(spot, site), j = s.j, out = angle(place(site, 0, 0), spot.at)
    Object.assign(j, at, { yaw: out })
    s.facing = out
    s.y = s.surface(at) - 0.74
    s.swimming = true
    s.vx = s.vz = s.vy = s.speed = 0
    s.pitch = 0.2
    this.done = null
    this.dive = { site, at: spot.at, t: 0, low: 0, plate: 0, ears: 0, cleared: 0, hurt: 0, phase: 'breathe', depth: 0, vy: 0, top: true }
    s.brief(`Rest to fill your lungs · ${s.key('dive')} to go · hold ${s.key('forward')} to fin · ${s.key('tidecall')} clears your ears`, 6, true)
    sound.play('bell')
    return true
  }
  stop() {
    this.dive = null
  }
  private leave(why: string) {
    this.stop()
    this.w.sim.brief(why, 2.6, true)
  }
  /** The chest gave out: the line brings you up, nothing is lost and nothing is paid */
  blackout() {
    this.leave('Your chest gave out · the line brought you up. No harm done.')
  }
  /** The dive key: down from the surface, or back up. True while under */
  turn(hit: boolean) {
    const d = this.dive
    if (!d) return false
    if (hit && d.phase === 'breathe') {
      d.phase = 'down'
      d.vy = 1.6 // the duck dive
      sound.play('water')
      this.w.sim.pulse('spray', 1.2)
    } else if (hit && d.phase === 'down') d.phase = 'up'
    return d.phase !== 'breathe'
  }
  /** The diver's height after this tick under the line. Full lungs carry him near the top; deep down he falls, and has to work to come back */
  swim(dt: number, y: number, sea: number, floor: number, kick: boolean) {
    const d = this.dive!, k = this.w.stroke, j = this.w.sim.j, spot = this.spot(d.site)!, at = this.station(spot, d.site)
    j.x = mix(j.x, at.x, clamp(dt * 3))
    j.z = mix(j.z, at.z, clamp(dt * 3))
    const depth = Math.max(0, -y), b = clamp((NEUTRAL - depth) / NEUTRAL, -1, 1)
    const push = kick ? k.rhythm * (this.w.perk('monofin') ? 1 : 0.6) + k.drive * 0.3 : 0
    let want = d.phase === 'down' ? (kick ? 1.9 + push - 0.45 * b : -0.9 * b) : -(kick ? 1.9 + push + 0.5 * b : 0.2 + 0.8 * b)
    if (want > 0) want *= this.sink
    d.vy = mix(d.vy, want, 1 - Math.exp(-dt * 3))
    const next = clamp(y - d.vy * dt, floor + 0.45, sea - 0.74)
    d.depth = Math.max(0, -next)
    d.top = next >= sea - 0.78
    return next
  }
  update(dt: number) {
    const d = this.dive
    if (!d) return
    const s = this.w.sim, j = s.j, i = s.input
    if (s.below || s.sailing || s.inBattle || s.drowning || dist(j, d.at) > 9) return this.leave('You left the line')
    if (d.phase === 'breathe') {
      if (!s.swimming) this.leave('You left the line')
      return
    }
    d.t += dt
    d.low = Math.max(d.low, d.depth)
    const was = d.ears
    // what the ears feel is the ratio to the last depth they were cleared at (Boyle)
    if (d.phase === 'down') d.ears = Math.max(0, Math.log((10 + d.depth) / (10 + d.cleared)) * 3.1)
    else (d.cleared = Math.min(d.cleared, d.depth)), (d.ears = 0)
    if (i.hit('tidecall')) {
      i.release.delete('tidecall')
      if (d.phase === 'down' && d.ears < this.easy) s.brief('Too soon · wait for the pressure', 1.2)
      else if (d.phase === 'down') {
        const late = d.ears > 1.05
        d.cleared = d.depth - (late ? 0.8 : 0)
        d.ears = Math.max(0, Math.log((10 + d.depth) / (10 + d.cleared)) * 3.1)
        if (late) s.brief('Late · clear sooner', 1.2)
        else s.pulse('spark', 0.7, j, 0xbff6ff)
        sound.play(late ? 'select' : 'note2')
      }
    }
    if (d.ears > 1.12) {
      if (was <= 1.12) {
        s.brief(`Your ears · ${s.key('tidecall')} to clear them`, 2.2)
        sound.play('hurt')
        s.shake = Math.max(s.shake, 0.12)
      }
      d.hurt += dt
      s.breath = Math.max(0.01, s.breath - dt * 1.4)
    }
    if (d.phase === 'down' && d.plate < PLATES.length && d.depth >= PLATES[d.plate] - 0.25) {
      d.plate++
      sound.play(d.plate === PLATES.length ? 'drop-legend' : 'note2')
      s.pulse('spark', 1.2, d.at, 0xffdc80)
      if (d.plate === PLATES.length) {
        d.phase = 'up'
        s.brief(`The bottom plate · now up, hold ${s.key('forward')}`, 2.4, true)
      }
    }
    if (d.phase === 'up' && d.top) this.finish()
  }
  private finish() {
    const d = this.dive!, s = this.w.sim, spot = this.spot(d.site)!, [g, silver, bronze] = spot.par
    this.dive = null
    if (!d.plate) return s.brief('No plate reached · rest, then try again', 2.6, true)
    const full = d.plate === PLATES.length, medal = full ? (d.t <= g ? 3 : d.t <= silver ? 2 : d.t <= bronze ? 1 : 0) : d.plate === PLATES.length - 1 ? 1 : 0
    const save = this.w.saveNow, key = `line:${d.site}`, had = (save.lines ??= {})[key], first = medal > (had?.medal ?? 0)
    save.lines[key] = { best: full ? Math.min(had?.best || d.t, d.t) : had?.best ?? 0, medal: Math.max(medal, had?.medal ?? 0), runs: (had?.runs ?? 0) + 1 }
    const gold = Math.round((first ? [0, 35, 65, 110][medal] : medal ? 10 : d.plate * 3) * (1 + d.site * 0.2))
    this.done = { site: d.site, depth: d.low, time: d.t, medal, full, gold, t: s.time }
    s.life.herald(medal ? `${MEDAL_NAMES[medal]} on the line` : 'Back from the line', `${d.low.toFixed(1)} m in ${d.t.toFixed(1)} s · +${gold} guanín${full ? '' : ' · the bottom plate still waits'}`, medal ? 'contract' : 'level', 4.2)
    s.life.spill(s.j, { gold, xp: 20 + d.plate * 6 + medal * 15, ...(first && medal === 3 ? { rolls: ['elite' as const] } : {}) })
    this.w.gain('dive', d.plate * 8 + (first ? medal * 25 : medal * 4))
    this.w.note({ kind: 'line', site: d.site, depth: d.low, medal })
    sound.play(medal ? 'seal' : 'clear')
    s.persist()
  }
}
