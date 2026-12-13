import { db } from "@/db";
import { chronicleEvents } from "@/db/schema";
import { ensureSeededSave } from "@/lib/saves";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSeededSave();
    const events = await db
      .select()
      .from(chronicleEvents)
      .orderBy(desc(chronicleEvents.createdAt))
      .limit(40);
    return NextResponse.json({
      events: events.map((e) => ({
        id: e.id,
        saveId: e.saveId,
        heroName: e.heroName,
        category: e.category,
        title: e.title,
        detail: e.detail,
        island: e.island,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error("GET /api/chronicle failed:", err);
    return NextResponse.json({ error: "Failed to load chronicle" }, { status: 500 });
  }
}
