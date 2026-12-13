import { db } from "@/db";
import { inventoryItems } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const transferSchema = z.object({
  itemId: z.string().min(1).max(48),
  from: z.enum(["backpack", "vault", "ship_hold"]),
  to: z.enum(["backpack", "vault", "ship_hold"]),
  quantity: z.number().int().min(1).max(999),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: raw } = await context.params;
    const saveId = Number(raw);
    if (!Number.isInteger(saveId) || saveId <= 0) {
      return NextResponse.json({ error: "Invalid save id" }, { status: 400 });
    }
    const body = await req.json();
    const parsed = transferSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid transfer request" }, { status: 400 });
    }
    const { itemId, from, to, quantity } = parsed.data;
    if (from === to) return NextResponse.json({ ok: true });

    await db.transaction(async (tx) => {
      const [src] = await tx
        .select()
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.saveId, saveId),
            eq(inventoryItems.container, from),
            eq(inventoryItems.itemId, itemId)
          )
        )
        .limit(1);
      if (!src || src.quantity < quantity) {
        throw new Error("INSUFFICIENT");
      }
      if (src.quantity === quantity) {
        await tx.delete(inventoryItems).where(eq(inventoryItems.id, src.id));
      } else {
        await tx
          .update(inventoryItems)
          .set({ quantity: src.quantity - quantity })
          .where(eq(inventoryItems.id, src.id));
      }

      const [dst] = await tx
        .select()
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.saveId, saveId),
            eq(inventoryItems.container, to),
            eq(inventoryItems.itemId, itemId)
          )
        )
        .limit(1);
      if (dst) {
        await tx
          .update(inventoryItems)
          .set({ quantity: dst.quantity + quantity })
          .where(eq(inventoryItems.id, dst.id));
      } else {
        await tx.insert(inventoryItems).values({
          saveId,
          container: to,
          itemId,
          quantity,
          slotIndex: 0,
          equipped: false,
        });
      }
    });

    const items = await db
      .select()
      .from(inventoryItems)
      .where(eq(inventoryItems.saveId, saveId));
    return NextResponse.json({ ok: true, inventory: items });
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT") {
      return NextResponse.json({ error: "Insufficient item quantity" }, { status: 400 });
    }
    console.error("POST /api/saves/[id]/storage failed:", err);
    return NextResponse.json({ error: "Transfer failed" }, { status: 500 });
  }
}
