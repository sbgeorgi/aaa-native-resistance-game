import { db } from '@/db'
import { playtests } from '@/db/schema'
import { isScenario } from '@/lib/trials'
import type { FieldMetrics } from '@/game/field'
import { desc } from 'drizzle-orm'

export const dynamic = 'force-dynamic'
const fields = { seconds: [1, 86400], meters: [0, 2000000], actions: [0, 20000], parries: [0, 20000], dodges: [0, 20000], shots: [0, 20000], fish: [0, 20000], gates: [0, 10] } as const

function validMetrics(input: unknown): input is FieldMetrics {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const record = input as Record<string, unknown>
  return typeof record.complete === 'boolean' && Object.entries(fields).every(([field, [min, max]]) => {
    const n = record[field]
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
  })
}

export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.includes('application/json')) return Response.json({ error: 'Use JSON.' }, { status: 415 })
    const source = await request.text()
    if (source.length > 1500) return Response.json({ error: 'Report is too large.' }, { status: 413 })
    const value = JSON.parse(source) as { mode?: unknown; metrics?: unknown } | null
    if (!value || !isScenario(value.mode) || !validMetrics(value.metrics)) return Response.json({ error: 'Invalid field report.' }, { status: 400 })
    const metrics = Object.fromEntries([...Object.keys(fields), 'complete'].map((k) => [k, (value.metrics as unknown as Record<string, unknown>)[k]]))
    const [row] = await db.insert(playtests).values({ run: { mode: value.mode, ...metrics } }).returning({ id: playtests.id })
    return Response.json({ id: row.id }, { status: 201 })
  } catch (error) {
    if (error instanceof SyntaxError) return Response.json({ error: 'Malformed JSON.' }, { status: 400 })
    return Response.json({ error: 'Field log is unavailable.' }, { status: 503 })
  }
}

export async function GET() {
  try {
    const recent = await db.select({ run: playtests.run, created: playtests.created }).from(playtests).orderBy(desc(playtests.created)).limit(6)
    return Response.json({ recent })
  } catch {
    return Response.json({ error: 'Field log is unavailable.' }, { status: 503 })
  }
}
