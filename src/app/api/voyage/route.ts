import { db } from '@/db'
import { voyages } from '@/db/schema'
import { normalizeSlot, validJourney } from '@/game/journey'
import { eq } from 'drizzle-orm'

export const dynamic = 'force-dynamic'
const result = (data: object, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store, private' } })
// Codes are random bearer capabilities; keep them out of GET URLs and referrers.
export async function POST(request: Request) {
  const size = Number(request.headers.get('content-length') || '0')
  if (size > 512000) return result({ error: 'The voyage exceeds the maximum save size.' }, 413)
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return result({ error: 'Expected a save or a recovery code.' }, 415)
  const raw = await request.text()
  if (raw.length > 512000) return result({ error: 'This save is too large.' }, 413)
  try {
    const data = JSON.parse(raw)
    if (typeof data?.code === 'string') {
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.code))
        return result({ error: 'Enter a valid voyage code.' }, 400)
      const [backup] = await db
        .select({ snapshot: voyages.snapshot })
        .from(voyages)
        .where(eq(voyages.id, data.code))
        .limit(1)
      return backup ? result(backup) : result({ error: 'No journey matches that code.' }, 404)
    }
    // Same path as a local load (SPEC2 §8.4): v3 -> v4 and gear sanitised first, then the strict check; the v4 form is stored
    const body = data?.snapshot
    const snapshot = body && typeof body === 'object' && !Array.isArray(body) ? normalizeSlot(body) : null
    if (!validJourney(snapshot)) return result({ error: 'Not a valid journey.' }, 422)
    const [stored] = await db
      .insert(voyages)
      .values({ snapshot })
      .returning({ code: voyages.id })
    return result(stored, 201)
  } catch (error) {
    if (error instanceof SyntaxError) return result({ error: 'Invalid request.' }, 400)
    return result({ error: 'Backup service unavailable. Local play is unaffected.' }, 503)
  }
}
