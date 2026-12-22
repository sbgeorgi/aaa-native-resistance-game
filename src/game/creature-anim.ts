// 0.18 creature animation rules (SPEC 5): pure and three-free, so tools/creature-pose-check.cjs runs them in node. creatures.ts applies them.

export type Loco = 'idle' | 'walk' | 'run'
export type AttackTiming = { crouch: number; land: number } | null
export type Cue = 'growl' | 'snort' | 'hiss' | 'bark' | 'squeal' | 'snap' | 'snarl' | 'yelp'

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

// Idle below 0.15 m/s; run enters at 2.8 m/s and leaves at 2.4 (no flicker at the threshold); else walk
export const locoClip = (prev: Loco, speed: number): Loco =>
  speed < 0.15 ? 'idle' : (prev === 'run' ? speed > 2.4 : speed >= 2.8) ? 'run' : 'walk'

// Clip speed for a ground speed: stride is metres per second at clip speed 1 (creatures.json)
export const timeScaleFor = (speed: number, stride: number) => (stride > 0 ? Math.min(1.6, Math.max(0.6, speed / stride)) : 1.6)

// Attack clip time: the wind-up (wind01 rising 0 -> 1 as the strike nears) plays [0, crouch], the committed dash plays [crouch, land],
// so the bite frame is the frame combat.ts lands the damage (dash end). dash01 < 0 = not dashing.
export const scrubTime = (attack: AttackTiming, duration: number, wind01: number, dash01: number) => {
  if (!attack) return 0
  const f = dash01 >= 0 ? attack.crouch + (attack.land - attack.crouch) * clamp01(dash01) : attack.crouch * clamp01(wind01)
  return f * duration
}

// Mixer rate by distance: full within 25 m, half to 60 m, frozen beyond or off screen
export const animRate = (dist: number, onScreen: boolean) => (!onScreen || dist > 60 ? 0 : dist > 25 ? 0.5 : 1)

// No death clip: the body rolls onto its side, 1.42 rad over the 0.6 s fall (dead01 = age / 0.6), eased
export const topple = (dead01: number) => {
  const k = clamp01(dead01)
  return 1.42 * k * k * (3 - 2 * k)
}

// Root lift through the lunge (m): tops up the attack clip's own root rise (`clipPeak`, sidecar attack.peak at the creature's scale; it
// peaks mid-dash) so the apex is `leap`, not leap + peak
export const leapLift = (dash01: number, leap: number, clipPeak: number) =>
  dash01 >= 0 ? Math.sin(clamp01(dash01) * Math.PI) * Math.max(0, leap - clipPeak) : 0

// Jaw overlay (rad): opens with the wind-up, wide through the lunge, snaps shut on the bite (dash 0.75 -> 0.9)
export const jawOpen = (wind01: number, dash01: number) =>
  dash01 >= 0 ? 0.42 * (1 - clamp01((dash01 - 0.75) / 0.15)) : wind01 >= 0 ? 0.3 * clamp01(wind01) : 0

// 0.26 the beasts built in code (critters.ts), told apart by foe name
export type Critter = 'Land crab' | 'Cave bat' | 'Boa' | 'Giant crab'
export const isCritter = (name: string): name is Critter => name === 'Land crab' || name === 'Cave bat' || name === 'Boa' || name === 'Giant crab'

// Emissive glow of a foe: the hit flash, and the warning while it winds up
export const flash = (hurt: number, wind01: number, heavy: boolean, dead: boolean): [number, number, number] => {
  const k = clamp01(hurt) * 0.26, // the soldiers' flash strength (actor.ts flash = mob.hurt, at most 0.26)
    warn = wind01 >= 0 && !dead ? (heavy ? 0.58 : 0.3) : 0
  return [k * 0.92 + warn, k * 0.24 + warn * 0.68, k * 0.06]
}

// Voice per model (SPEC-AMEND 25): a tell while it winds up, a cry as the lunge lands, one on death
export const CUES: Record<'hog' | 'alano' | 'crocodile' | 'jaguar' | 'barracuda' | 'moray' | 'shark' | 'octopus' | 'oldtooth' | Critter, { tell: Cue; impact: Cue; death: Cue }> = {
  hog: { tell: 'snort', impact: 'squeal', death: 'squeal' },
  alano: { tell: 'growl', impact: 'bark', death: 'yelp' },
  crocodile: { tell: 'hiss', impact: 'snap', death: 'hiss' },
  jaguar: { tell: 'growl', impact: 'snarl', death: 'yelp' },
  barracuda: { tell: 'snap', impact: 'snap', death: 'hiss' },
  moray: { tell: 'hiss', impact: 'snap', death: 'hiss' },
  shark: { tell: 'snort', impact: 'snap', death: 'hiss' },
  octopus: { tell: 'hiss', impact: 'snap', death: 'hiss' },
  oldtooth: { tell: 'snort', impact: 'snap', death: 'hiss' },
  'Land crab': { tell: 'snap', impact: 'snap', death: 'snap' },
  'Cave bat': { tell: 'squeal', impact: 'snap', death: 'squeal' },
  Boa: { tell: 'hiss', impact: 'snap', death: 'hiss' },
  'Giant crab': { tell: 'snort', impact: 'snap', death: 'hiss' },
}
