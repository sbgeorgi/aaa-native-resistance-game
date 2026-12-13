import { db } from "@/db";
import { saveSlots } from "@/db/schema";
import { createNewSave, ensureSeededSave } from "@/lib/saves";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  slotName: z.string().min(1).max(60).optional(),
  heroName: z.string().min(1).max(36).optional(),
  heroOutfit: z.enum(["amana", "araya"]).optional(),
});

export async function GET() {
  try {
    await ensureSeededSave();
    const rows = await db
      .select()
      .from(saveSlots)
      .orderBy(desc(saveSlots.updatedAt))
      .limit(12);

    const summaries = rows.map((r) => ({
      id: r.id,
      slotName: r.slotName,
      heroName: r.heroName,
      heroOutfit: r.heroOutfit,
      currentIsland: r.currentIsland,
      level: r.level,
      hp: r.hp,
      maxHp: r.maxHp,
      guaninGold: r.guaninGold,
      pearls: r.pearls,
      playtimeSeconds: r.playtimeSeconds,
      campaignComplete: r.campaignComplete,
      liberatedCount: r.worldState?.liberatedIslands?.length ?? 1,
      shrinesCount: r.worldState?.awakenedShrines?.length ?? 0,
      questsCompleted: r.worldState?.stats?.questsCompleted ?? 0,
      updatedAt: r.updatedAt.toISOString(),
    }));

    return NextResponse.json({ saves: summaries });
  } catch (err) {
    console.error("GET /api/saves failed:", err);
    return NextResponse.json({ error: "Failed to list save slots" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid save payload", issues: parsed.error.issues }, { status: 400 });
    }
    const save = await createNewSave({
      slotName: parsed.data.slotName ?? "New Sovereign Journey",
      heroName: parsed.data.heroName ?? "Amana",
      heroOutfit: parsed.data.heroOutfit ?? "amana",
    });
    return NextResponse.json({ save }, { status: 201 });
  } catch (err) {
    console.error("POST /api/saves failed:", err);
    return NextResponse.json({ error: "Failed to create save slot" }, { status: 500 });
  }
}
