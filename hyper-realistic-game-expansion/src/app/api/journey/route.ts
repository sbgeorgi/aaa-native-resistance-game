import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { journeys } from '@/db/schema';
import { validate } from '@/game/tales';

export const dynamic = 'force-dynamic';
const cookie = 'araya-profile';
async function profile() {
  const jar = await cookies();
  let id = jar.get(cookie)?.value;
  if (!id || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    id = crypto.randomUUID();
    jar.set(cookie, id, { path: '/api/journey', httpOnly: true, sameSite: 'lax', maxAge: 31536000 });
  }
  return id;
}
export async function GET() {
  const id = await profile();
  const [save] = await db
    .select({ snapshot: journeys.snapshot })
    .from(journeys)
    .where(eq(journeys.profile, id))
    .limit(1);
  return NextResponse.json(
    { save: save?.snapshot ?? null },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
export async function PUT(req: NextRequest) {
  if (!req.headers.get('content-type')?.includes('application/json'))
    return new Response(null, { status: 415 });
  const raw = await req.text();
  if (raw.length > 48000) return new Response(null, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!validate(body)) return NextResponse.json({ error: 'Invalid journey' }, { status: 422 });
  const id = await profile();
  const snapshot = { ...body };
  await db
    .insert(journeys)
    .values({ profile: id, snapshot })
    .onConflictDoUpdate({ target: journeys.profile, set: { snapshot, updated: new Date() } });
  return NextResponse.json({ ok: true });
}
