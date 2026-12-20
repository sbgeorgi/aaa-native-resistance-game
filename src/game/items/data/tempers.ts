// 0.19 tempering manuals and masterwork costs.
import type { MaterialId, TemperManualDef } from '../types'

export const TEMPER_CHARGES = 5
export const TEMPER_MAX = 2
export const TEMPER_MANUALS: readonly TemperManualDef[] = []
// Cost of masterwork rank n (1..12): MW_COST[n - 1].
export const MW_COST: readonly { gold: number; mats: Partial<Record<MaterialId, number>> }[] = []
