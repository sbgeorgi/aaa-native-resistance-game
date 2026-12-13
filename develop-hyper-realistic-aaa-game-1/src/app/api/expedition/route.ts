import { NextRequest, NextResponse } from 'next/server'
import { eq, lte } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { db } from '@/db'
import { expeditions } from '@/db/schema'
import { isJourney } from '@/lib/save-validation'

export const dynamic = 'force-dynamic'
const cookie = 'tideborn_expedition'
function session(request: NextRequest) {
  const value = request.cookies.get(cookie)?.value
  return value && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value) ? value : randomUUID()
}
function response(data: unknown, id: string, request: NextRequest) {
  const res = NextResponse.json(data, { headers: { 'Cache-Control': 'no-store, private' } })
  res.cookies.set(cookie, id, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 31536000, secure: request.nextUrl.protocol === 'https:' })
  return res
}
export async function GET(request: NextRequest) {
  const id = session(request)
  try {
    const [row] = await db.select({ journey: expeditions.journey }).from(expeditions).where(eq(expeditions.id,id)).limit(1)
    return response({ journey: row?.journey ?? null }, id, request)
  } catch { return NextResponse.json({ error: 'Save service unavailable. Your local expedition is safe.' }, { status: 503 }) }
}
export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin')
  if (origin) {
    let host: string
    try { host = new URL(origin).host } catch { return NextResponse.json({ error: 'Invalid origin' }, { status: 403 }) }
    if (![request.nextUrl.host,request.headers.get('host'),request.headers.get('x-forwarded-host')].includes(host)) return NextResponse.json({ error: 'Origin mismatch' }, { status: 403 })
  }
  if (!request.headers.get('content-type')?.includes('application/json')) return NextResponse.json({ error: 'JSON required' }, { status: 415 })
  try {
    const text = await request.text()
    if (text.length > 45000) return NextResponse.json({ error: 'Save is too large' }, { status: 413 })
    let journey: unknown
    try { journey = JSON.parse(text) } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }
    if (!isJourney(journey)) return NextResponse.json({ error: 'Invalid journey' }, { status: 422 })
    const id = session(request)
    await db.insert(expeditions).values({ id, journey, revision: journey.savedAt }).onConflictDoUpdate({ target: expeditions.id, set: { journey, revision: journey.savedAt, updatedAt: new Date() }, setWhere: lte(expeditions.revision,journey.savedAt) })
    return response({ saved: true, revision: journey.savedAt }, id, request)
  } catch { return NextResponse.json({ error: 'Saving locally until the archive reconnects.' }, { status: 503 }) }
}
