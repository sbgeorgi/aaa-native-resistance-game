// The Armory bench (0.19): attributes, sockets, gems, aspects, tempering, masterwork, junk and the gear vault.
// Same rules as craft.ts: a mutator never edits an item in place. It replaces the item object (and the equipped map or the
// stash array that holds it), bumps gearVersion, and returns Ok. A locked item refuses every change except toggleJunk.
import type { AttrKey, ItemInstance, JourneyLike } from './types'

export type Ok = { ok: true } | { ok: false; reason: string }
export type ForgeJourney = JourneyLike & { gearVersion?: number; gold: number }
const todo: Ok = { ok: false, reason: 'not built' }

export const GEAR_VAULT_MAX = 120
export const respecCost = (level: number) => 20 * level
export const GEM_COMBINE_COUNT = 3

// ---- attributes ----
export function allocateAttr(j: ForgeJourney, attr: AttrKey, n = 1): Ok { void j; void attr; void n; return todo }
export function respecAttrs(j: ForgeJourney): Ok { void j; return todo }
// ---- sockets, gems and glyphs ----
export function socketCap(item: ItemInstance): number { void item; return 0 }
export function addSocket(j: ForgeJourney, uid: string): Ok { void j; void uid; return todo }
export function socketInto(j: ForgeJourney, uid: string, index: number, id: string): Ok { void j; void uid; void index; void id; return todo }
export function unsocket(j: ForgeJourney, uid: string, index: number): Ok { void j; void uid; void index; return todo }
export function combineGems(j: ForgeJourney, id: string): Ok { void j; void id; return todo }
// ---- aspects ----
export function extractAspect(j: ForgeJourney, uid: string): Ok { void j; void uid; return todo }
export function imprintAspect(j: ForgeJourney, uid: string, aspectId: string): Ok { void j; void uid; void aspectId; return todo }
// ---- tempering ----
export function learnManual(j: ForgeJourney, manualId: string): Ok { void j; void manualId; return todo }
export function temperItem(j: ForgeJourney, uid: string, manualId: string, rng: () => number): Ok { void j; void uid; void manualId; void rng; return todo }
// ---- masterwork ----
export function masterwork(j: ForgeJourney, uid: string, rng: () => number): Ok { void j; void uid; void rng; return todo }
export function resetMasterwork(j: ForgeJourney, uid: string): Ok { void j; void uid; return todo }
// ---- junk and vault ----
export function toggleJunk(j: ForgeJourney, uid: string): Ok { void j; void uid; return todo }
export function salvageJunk(j: ForgeJourney): { count: number; tidestones: number } { void j; return { count: 0, tidestones: 0 } }
export function moveToVault(j: ForgeJourney, uid: string): Ok { void j; void uid; return todo }
export function moveFromVault(j: ForgeJourney, uid: string): Ok { void j; void uid; return todo }
