// What a practice trial keeps in this browser: the best clear per trial and difficulty, and the mute choice. Never the campaign save.
import { scenarios, type ScenarioId } from './trials'

export type TrialRun = { won: boolean; seconds: number; vitality: number; parries: number; dodges: number; taken: number; score: number; reason: string }
export type TrialBest = { score: number; seconds: number }

const BESTS = 'tideborn.trial-bests.v1', MUTED = 'tideborn.trial-muted'
export const rankOf = (score: number) => score >= 895 ? 'S' : score >= 805 ? 'A' : score >= 690 ? 'B' : 'C'
export const nextScenario = (id: ScenarioId) => scenarios[scenarios.findIndex((s) => s.id === id) + 1]

// Storage can be blocked (the getter itself throws) or hold anything at all
function stored(): Record<string, unknown> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(BESTS) ?? '{}')
    return all && typeof all === 'object' && !Array.isArray(all) ? all as Record<string, unknown> : {}
  } catch { return {} }
}
function valid(value: unknown): TrialBest | null {
  const { score, seconds } = (value ?? {}) as Partial<TrialBest>
  return Number.isInteger(score) && score! >= 0 && score! <= 1000 && Number.isInteger(seconds) && seconds! >= 1 ? { score: score!, seconds: seconds! } : null
}

/** The best to show after this run, and whether this run beat an earlier one. A lost run records nothing */
export function recordBest(mode: ScenarioId, difficulty: string, run: TrialRun): { best: TrialBest | null; beaten: boolean } {
  const all = stored(), id = `${mode}:${difficulty}`, old = valid(all[id])
  if (!run.won || (old && (old.score > run.score || (old.score === run.score && old.seconds <= run.seconds)))) return { best: old, beaten: false }
  const best = { score: run.score, seconds: run.seconds }
  try { localStorage.setItem(BESTS, JSON.stringify({ ...all, [id]: best })) } catch { /* the card still shows this run */ }
  return { best, beaten: !!old }
}

export function readMuted() {
  try { return localStorage.getItem(MUTED) === '1' } catch { return false }
}
export function writeMuted(muted: boolean) {
  try { localStorage.setItem(MUTED, muted ? '1' : '0') } catch { /* kept for this visit only */ }
}
