import { db } from "@/db";
import { chronicleEvents, inventoryItems, questProgress, saveSlots } from "@/db/schema";
import { loadSaveById } from "@/lib/saves";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  slotName: z.string().min(1).max(60).optional(),
  heroName: z.string().min(1).max(36).optional(),
  heroOutfit: z.enum(["amana", "araya"]).optional(),
  currentIsland: z.string().max(48),
  posX: z.number().finite(),
  posY: z.number().finite(),
  posZ: z.number().finite(),
  yaw: z.number().finite(),
  hp: z.number().int().min(0).max(9999),
  maxHp: z.number().int().min(1).max(9999),
  spirit: z.number().int().min(0).max(9999),
  maxSpirit: z.number().int().min(1).max(9999),
  stamina: z.number().int().min(0).max(9999),
  level: z.number().int().min(1).max(100),
  xp: z.number().int().min(0),
  guaninGold: z.number().int().min(0),
  pearls: z.number().int().min(0),
  equippedWeapon: z.string().max(40),
  timeOfDay: z.number().finite(),
  playtimeSeconds: z.number().int().min(0),
  campaignComplete: z.boolean(),
  worldState: z.object({
    liberatedIslands: z.array(z.string()),
    awakenedShrines: z.array(z.string()),
    defeatedBosses: z.array(z.string()),
    lootedChests: z.array(z.string()),
    unlockedWeapons: z.array(z.string()),
    discoveredCodex: z.array(z.string()),
    blessedSpirits: z.array(z.string()),
    waypoint: z
      .object({ x: z.number(), z: z.number(), label: z.string() })
      .nullable(),
    boats: z.array(
      z.object({
        id: z.string(),
        kind: z.enum(["canoe", "launch", "caravel", "galleon"]),
        x: z.number(),
        z: z.number(),
        yaw: z.number(),
        captured: z.boolean(),
      })
    ),
    stats: z.object({
      enemiesDefeated: z.number().int().min(0),
      bossesDefeated: z.number().int().min(0),
      shipsCaptured: z.number().int().min(0),
      itemsGathered: z.number().int().min(0),
      distanceTraveled: z.number().min(0),
      shrinesAwakened: z.number().int().min(0),
      questsCompleted: z.number().int().min(0),
    }),
    settings: z
      .object({
        quality: z.enum(["auto", "ultra", "high", "performance"]),
        sound: z.boolean(),
        volume: z.number().min(0).max(100),
        sensitivity: z.number().min(5).max(100),
        fov: z.number().min(45).max(95),
        showFps: z.boolean(),
        timeLock: z.enum(["cycle", "dawn", "noon", "golden", "dusk", "night"]),
      })
      .optional(),
  }),
  inventory: z.array(
    z.object({
      itemId: z.string().max(48),
      quantity: z.number().int().min(1).max(999),
      container: z.enum(["backpack", "vault", "ship_hold"]),
      slotIndex: z.number().int().min(0).max(200),
      equipped: z.boolean().optional(),
    })
  ),
  quests: z.array(
    z.object({
      questId: z.string().max(48),
      status: z.enum(["available", "active", "completed"]),
      step: z.number().int().min(0),
      progress: z.record(z.string(), z.number()),
      tracked: z.boolean(),
    })
  ),
  newEvents: z
    .array(
      z.object({
        category: z.string().max(32),
        title: z.string().max(120),
        detail: z.string().max(400),
        island: z.string().max(48),
      })
    )
    .optional(),
});

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: raw } = await context.params;
    const id = parseId(raw);
    if (!id) return NextResponse.json({ error: "Invalid save id" }, { status: 400 });
    const save = await loadSaveById(id);
    if (!save) return NextResponse.json({ error: "Save not found" }, { status: 404 });
    return NextResponse.json({ save });
  } catch (err) {
    console.error("GET /api/saves/[id] failed:", err);
    return NextResponse.json({ error: "Failed to load save" }, { status: 500 });
  }
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: raw } = await context.params;
    const id = parseId(raw);
    if (!id) return NextResponse.json({ error: "Invalid save id" }, { status: 400 });

    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid save snapshot", issues: parsed.error.issues },
        { status: 400 }
      );
    }
    const d = parsed.data;

    const [existing] = await db
      .select({ id: saveSlots.id, heroName: saveSlots.heroName })
      .from(saveSlots)
      .where(eq(saveSlots.id, id))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Save not found" }, { status: 404 });
    }

    await db.transaction(async (tx) => {
      await tx
        .update(saveSlots)
        .set({
          ...(d.slotName ? { slotName: d.slotName } : {}),
          ...(d.heroName ? { heroName: d.heroName } : {}),
          ...(d.heroOutfit ? { heroOutfit: d.heroOutfit } : {}),
          currentIsland: d.currentIsland,
          posX: d.posX,
          posY: d.posY,
          posZ: d.posZ,
          yaw: d.yaw,
          hp: d.hp,
          maxHp: d.maxHp,
          spirit: d.spirit,
          maxSpirit: d.maxSpirit,
          stamina: d.stamina,
          level: d.level,
          xp: d.xp,
          guaninGold: d.guaninGold,
          pearls: d.pearls,
          equippedWeapon: d.equippedWeapon,
          timeOfDay: d.timeOfDay,
          playtimeSeconds: d.playtimeSeconds,
          campaignComplete: d.campaignComplete,
          worldState: d.worldState,
          updatedAt: new Date(),
        })
        .where(eq(saveSlots.id, id));

      await tx.delete(inventoryItems).where(eq(inventoryItems.saveId, id));
      if (d.inventory.length > 0) {
        // Deduplicate by (container, itemId)
        const merged = new Map<string, (typeof d.inventory)[number]>();
        for (const item of d.inventory) {
          const key = `${item.container}:${item.itemId}`;
          const prev = merged.get(key);
          if (prev) prev.quantity += item.quantity;
          else merged.set(key, { ...item });
        }
        await tx.insert(inventoryItems).values(
          Array.from(merged.values()).map((item, idx) => ({
            saveId: id,
            container: item.container,
            itemId: item.itemId,
            quantity: Math.min(999, item.quantity),
            slotIndex: item.slotIndex ?? idx,
            equipped: Boolean(item.equipped),
          }))
        );
      }

      await tx.delete(questProgress).where(eq(questProgress.saveId, id));
      if (d.quests.length > 0) {
        await tx.insert(questProgress).values(
          d.quests.map((q) => ({
            saveId: id,
            questId: q.questId,
            status: q.status,
            step: q.step,
            progress: q.progress,
            tracked: q.tracked,
            updatedAt: new Date(),
          }))
        );
      }

      if (d.newEvents && d.newEvents.length > 0) {
        const hero = d.heroName ?? existing.heroName;
        await tx.insert(chronicleEvents).values(
          d.newEvents.map((e) => ({
            saveId: id,
            heroName: hero,
            category: e.category,
            title: e.title,
            detail: e.detail,
            island: e.island,
          }))
        );
      }
    });

    return NextResponse.json({ ok: true, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.error("PUT /api/saves/[id] failed:", err);
    return NextResponse.json({ error: "Failed to persist save" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: raw } = await context.params;
    const id = parseId(raw);
    if (!id) return NextResponse.json({ error: "Invalid save id" }, { status: 400 });
    await db.delete(saveSlots).where(eq(saveSlots.id, id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/saves/[id] failed:", err);
    return NextResponse.json({ error: "Failed to delete save" }, { status: 500 });
  }
}
