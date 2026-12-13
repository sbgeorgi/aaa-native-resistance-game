import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { gameSaves, inventoryItems, questProgress } from "@/db/schema";
import { QUESTS, STARTER_BACKPACK, STARTER_STORAGE } from "@/lib/catalog";

export const dynamic = "force-dynamic";

const CreateSaveSchema = z.object({
  slotNumber: z.number().int().min(1).max(6).default(1),
  label: z.string().min(1).max(80).optional(),
  heroId: z.enum(["amana", "araya"]).default("amana"),
  heroName: z.string().min(1).max(40).optional(),
});

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(gameSaves)
      .orderBy(desc(gameSaves.updatedAt))
      .limit(12);

    const summaries = rows.map((r) => ({
      id: r.id,
      slotNumber: r.slotNumber,
      label: r.label,
      heroId: r.heroId,
      heroName: r.heroName,
      level: r.level,
      guanin: r.guanin,
      liberatedCount: Array.isArray(r.liberatedIslands) ? r.liberatedIslands.length : 0,
      shrinesCount: Array.isArray(r.awakenedShrines) ? r.awakenedShrines.length : 0,
      bossesCount: Array.isArray(r.defeatedBosses) ? r.defeatedBosses.length : 0,
      victory: r.victory,
      playSeconds: r.stats?.playSeconds ?? 0,
      updatedAt: r.updatedAt.toISOString(),
    }));

    return NextResponse.json({ saves: summaries });
  } catch (err) {
    console.error("GET /api/saves error:", err);
    return NextResponse.json({ error: "Failed to list saves", saves: [] }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = CreateSaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid save request", details: parsed.error.flatten() }, { status: 400 });
    }

    const { slotNumber, heroId } = parsed.data;
    const heroName = parsed.data.heroName?.trim() || (heroId === "araya" ? "Araya" : "Amana");
    const label = parsed.data.label?.trim() || `Slot ${slotNumber} · ${heroName}`;

    const created = await db.transaction(async (tx) => {
      // Replace existing save in same slot cleanly
      await tx.delete(gameSaves).where(eq(gameSaves.slotNumber, slotNumber));

      const [save] = await tx
        .insert(gameSaves)
        .values({
          slotNumber,
          label,
          heroId,
          heroName,
          posX: -156,
          posY: 2.5,
          posZ: 176,
          yaw: 0.65,
          hp: 120,
          maxHp: 120,
          stamina: 100,
          maxStamina: 100,
          spirit: 45,
          maxSpirit: 100,
          level: 1,
          xp: 0,
          guanin: 35,
          equippedWeapon: "tidecall",
          unlockedWeapons: ["tidecall", "macana", "azagaya", "bow", "dagger"],
          weaponTiers: {},
          liberatedIslands: [],
          awakenedShrines: [],
          defeatedBosses: [],
          discoveredCodex: ["aroa_yara", "bohio", "tidecall", "barbacoa"],
          activeQuestId: "main_dawn",
          timeOfDay: 7.6,
          weather: "golden",
        })
        .returning();

      const invRows = [
        ...STARTER_BACKPACK.map((it, idx) => ({
          saveId: save.id,
          container: "backpack",
          itemId: it.itemId,
          quantity: it.quantity,
          slotIndex: idx,
        })),
        ...STARTER_STORAGE.map((it, idx) => ({
          saveId: save.id,
          container: "storage",
          itemId: it.itemId,
          quantity: it.quantity,
          slotIndex: idx,
        })),
      ];
      if (invRows.length > 0) await tx.insert(inventoryItems).values(invRows);

      const qRows = QUESTS.map((q) => ({
        saveId: save.id,
        questId: q.id,
        status: q.id === "main_dawn" || q.id === "side_offering" ? "active" : "available",
        progress: 0,
        target: q.target,
      }));
      if (qRows.length > 0) await tx.insert(questProgress).values(qRows);

      return { save, invRows, qRows };
    });

    return NextResponse.json(
      {
        save: {
          ...created.save,
          updatedAt: created.save.updatedAt.toISOString(),
          backpack: STARTER_BACKPACK.map((it, i) => ({ ...it, slotIndex: i })),
          storage: STARTER_STORAGE.map((it, i) => ({ ...it, slotIndex: i })),
          quests: created.qRows.map((q) => ({
            questId: q.questId,
            status: q.status,
            progress: q.progress,
            target: q.target,
          })),
          markers: [],
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/saves error:", err);
    return NextResponse.json({ error: "Failed to create save" }, { status: 500 });
  }
}
