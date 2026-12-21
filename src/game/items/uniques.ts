// Unique and set hook registry (SPEC2 §6.6, §15.3). Pure: a hook only transforms the value its call site passes in.
// The unique data (UNIQUES, SETS) lives in data.ts (T0). Nothing here deals damage; damage always goes through damage().
//
// Hook -> call site -> value meaning -> result
//   riposte_x3            riposte multiplier (combat.ts:403-409)    2.1 base            -> 3.2 (replaces, H12)
//   rear_bonus_1_5        rear strike multiplier (combat.ts:586-590) REAR_MULT 1.3 base  -> 1.5 (replaces, H16)
//   sunburst_power_plus   power() sunburst hit (combat.ts:631)      damage              -> x1.25
//   storm_double          stormGain (combat.ts:305-307)             gain                -> x2
//   slip_stamina          slip() stamina (combat.ts:276-287)        14 base             -> 24 (replaces)
//   sail_speed_plus       sailing speed (simulation.ts:1124)        speed               -> x1.15
//   kill_pulse            kill block (combat.ts:441-449)            stormGain 0 base    -> +1
//   life_on_kill         kill block (combat.ts:441-449)            heal 0 base         -> +4
//   block_full           block branch (combat.ts mit)              block factor        -> x0.7 (H13: then the 0.4 floor)
//   parry_window_plus    parry window (combat.ts damage())         window seconds      -> x1.25
//   xp_gold_split        xp() and kill gold                        1+xpGain, 1+goldFind -> x1.25 (M5)
// Identity here, the call site does the work: shockwave_on_knock (amount x0.35 splash), feint_refund_crit (hookActive),
//   tide_grapple_pulse (18 per foe on the grapple heal)
// The Mythic signatures (0.24):
//   long_storm           Storm's shield time (combat.ts power())    seconds             -> x2; a kill inside it gives 6 storm
//   skill_echo           power(): half the casts of Sunburst, Storm and Call repeat at ECHO_POWER
//   fifth_nova           hit(): every fifth strike bursts for FIFTH_NOVA % around its target
//   last_breath          damage(): a killing blow leaves 1 life and heals LAST_BREATH_HEAL %, once per LAST_BREATH_CD seconds
//   set_plus_one         stats.ts computeStats: one more piece of every set worn
import type { HookId, StatKey } from './types'

export const ECHO_CHANCE = 0.5, ECHO_POWER = 0.5, FIFTH_NOVA = 150, LONG_STORM_KILL = 6, LAST_BREATH_HEAL = 20, LAST_BREATH_CD = 60

export type { HookId }

export interface HookCtx {
  readonly activeHooks: ReadonlySet<HookId>
  readonly stats: Readonly<Record<StatKey, number>>
}

export function hookActive(id: HookId, ctx: HookCtx): boolean {
  return ctx.activeHooks.has(id)
}

export function applyHook<T extends number>(id: HookId, ctx: HookCtx, value: T): T {
  if (!hookActive(id, ctx)) return value
  switch (id) {
    case 'riposte_x3': return 3.2 as T
    case 'rear_bonus_1_5': return 1.5 as T
    case 'sunburst_power_plus': return (value * 1.25) as T
    case 'storm_double': return (value * 2) as T
    case 'slip_stamina': return 24 as T
    case 'sail_speed_plus': return (value * 1.15) as T
    case 'kill_pulse': return (value + 1) as T
    case 'life_on_kill': return (value + 4) as T
    case 'block_full': return (value * 0.7) as T
    case 'parry_window_plus': return (value * 1.25) as T
    case 'xp_gold_split': return (value * 1.25) as T
    case 'long_storm': return (value * 2) as T
    case 'shockwave_on_knock':
    case 'feint_refund_crit':
    case 'tide_grapple_pulse':
    case 'skill_echo':
    case 'fifth_nova':
    case 'last_breath':
    case 'set_plus_one':
      return value
  }
}
