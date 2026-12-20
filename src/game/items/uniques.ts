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
//   block_full           block branch (combat.ts:339-341)          block factor        -> 0.12 (replaces)
// Identity (no number in SPEC2, UNSPECIFIED, the lead must set it; see the T1 report):
//   parry_window_plus, xp_gold_split, shockwave_on_knock, feint_refund_crit, tide_grapple_pulse
import type { HookId, StatKey } from './types'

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
    case 'block_full': return 0.12 as T
    // UNSPECIFIED: SPEC2 gives no number for these; identity until the lead sets one.
    case 'parry_window_plus':
    case 'xp_gold_split':
    case 'shockwave_on_knock':
    case 'feint_refund_crit':
    case 'tide_grapple_pulse':
      return value
  }
}
