import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { gameSaves, inventoryItems, questProgress, worldMarkers } from "@/db/schema";
import { SavePayloadSchema } from "@/lib/save-types";

export const dynamic = "force-dynamic";

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ error: "Invalid save id" }, { status: 400 });

  try {
    const [save] = await db.select().from(gameSaves).where(eq(gameSaves.id, id));
    if (!save) return NextResponse.json({ error: "Save not found" }, { status: 404 });

    const [items, quests, markers] = await Promise.all([
      db.select().from(inventoryItems).where(eq(inventoryItems.saveId, id)),
      db.select().from(questProgress).where(eq(questProgress.saveId, id)),
      db.select().from(worldMarkers).where(eq(worldMarkers.saveId, id)),
    ]);

    return NextResponse.json({
      save: {
        ...save,
        updatedAt: save.updatedAt.toISOString(),
        backpack: items
          .filter((i) => i.container === "backpack")
          .sort((a, b) => a.slotIndex - b.slotIndex)
          .map((i) => ({ itemId: i.itemId, quantity: i.quantity, slotIndex: i.slotIndex })),
        storage: items
          .filter((i) => i.container === "storage")
          .sort((a, b) => a.slotIndex - b.slotIndex)
          .map((i) => ({ itemId: i.itemId, quantity: i.quantity, slotIndex: i.slotIndex })),
        quests: quests.map((q) => ({
          questId: q.questId,
          status: q.status,
          progress: q.progress,
          target: q.target,
        })),
        markers: markers.map((m) => ({ markerKey: m.markerKey, kind: m.kind })),
      },
    });
  } catch (err) {
    console.error("GET /api/saves/[id] error:", err);
    return NextResponse.json({ error: "Failed to load save" }, { status: 500 });
  }
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ error: "Invalid save id" }, { status: 400 });

  try {
    const body = await req.json();
    const parsed = SavePayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid save payload", details: parsed.error.flatten() }, { status: 400 });
    }
    const d = parsed.data;

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select({ id: gameSaves.id }).from(gameSaves).where(eq(gameSaves.id, id));
      if (!existing) return null;

      const [row] = await tx
        .update(gameSaves)
        .set({
          label: d.label ?? `Slot · ${d.heroName}`,
          heroId: d.heroId,
          heroName: d.heroName,
          posX: d.posX,
          posY: d.posY,
          posZ: d.posZ,
          yaw: d.yaw,
          hp: d.hp,
          maxHp: d.maxHp,
          stamina: d.stamina,
          maxStamina: d.maxStamina,
          spirit: d.spirit,
          maxSpirit: d.maxSpirit,
          level: d.level,
          xp: d.xp,
          guanin: d.guanin,
          equippedWeapon: d.equippedWeapon,
          unlockedWeapons: d.unlockedWeapons,
          weaponTiers: d.weaponTiers,
          liberatedIslands: d.liberatedIslands,
          awakenedShrines: d.awakenedShrines,
          defeatedBosses: d.defeatedBosses,
          discoveredCodex: d.discoveredCodex,
          activeQuestId: d.activeQuestId,
          timeOfDay: d.timeOfDay,
          weather: d.weather,
          stats: d.stats,
          victory: d.victory,
          updatedAt: new Date(),
        })
        .where(eq(gameSaves.id, id))
        .returning();

      await tx.delete(inventoryItems).where(eq(inventoryItems.saveId, id));
      // Deduplicate by itemId per container to satisfy unique constraint
      const merge = (arr: typeof d.backpack, container: string) => {
        const map = new Map<string, number>();
        for (const it of arr) {
          map.set(it.itemId, (map.get(it.itemId) ?? 0) + it.quantity);
        }
        return Array.from(map.entries()).map(([itemId, quantity], slotIndex) => ({
          saveId: id,
          container,
          itemId,
          quantity,
          slotIndex,
        }));
      };
      const inv = [...merge(d.backpack, "backpack"), ...merge(d.storage, "storage")];
      if (inv.length > 0) await tx.insert(inventoryItems).values(inv);

      await tx.delete(questProgress).where(eq(questProgress.saveId, id));
      if (d.quests.length > 0) {
        const qMap = new Map<string, (typeof d.quests)[number]>();
        for (const q of d.quests) qMap.set(q.questId, q);
        await tx.insert(questProgress).values(
          Array.from(qMap.values()).map((q) => ({
            saveId: id,
            questId: q.questId,
            status: q.status,
            progress: q.progress,
            target: q.target,
          }))
        );
      }

      await tx.delete(worldMarkers).where(eq(worldMarkers.saveId, id));
      if (d.markers.length > 0) {
        const mMap = new Map<string, string>();
        for (const m of d.markers) mMap.set(m.markerKey, m.kind);
        await tx.insert(worldMarkers).values(
          Array.from(mMap.entries()).map(([markerKey, kind]) => ({
            saveId: id,
            markerKey,
            kind,
          }))
        );
      }

      return row;
    });

    if (!updated) return NextResponse.json({ error: "Save not found" }, { status: 404 });
    return NextResponse.json({ ok: true, updatedAt: updated.updatedAt.toISOString() });
  } catch (err) {
    console.error("PUT /api/saves/[id] error:", err);
    return NextResponse.json({ error: "Failed to persist save" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: raw } = await ctx.params;
  const id = parseId(raw);
  if (!id) return NextResponse.json({ error: "Invalid save id" }, { status: 400 });

  try {
    await db.delete(gameSaves).where(eq(gameSaves.id, id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/saves/[id] error:", err);
    return NextResponse.json({ error: "Failed to delete save" }, { status: 500 });
  }
}
