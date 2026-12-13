import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { chronicleRecords } from "@/db/schema";

export const dynamic = "force-dynamic";

const RecordSchema = z.object({
  heroName: z.string().min(1).max(40),
  heroId: z.enum(["amana", "araya"]).default("amana"),
  title: z.string().min(1).max(80).default("Guardian of the Tides"),
  level: z.number().int().min(1).max(100),
  islandsFreed: z.number().int().min(0).max(20),
  bossesSlain: z.number().int().min(0).max(50),
  enemiesDefeated: z.number().int().min(0).max(100000),
  guanin: z.number().int().min(0).max(10000000),
  playSeconds: z.number().int().min(0).max(10000000),
  victory: z.boolean().default(false),
});

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(chronicleRecords)
      .orderBy(
        desc(chronicleRecords.victory),
        desc(chronicleRecords.islandsFreed),
        desc(chronicleRecords.bossesSlain),
        desc(chronicleRecords.level),
        desc(chronicleRecords.guanin)
      )
      .limit(20);
    return NextResponse.json({ records: rows });
  } catch (err) {
    console.error("GET /api/chronicle error:", err);
    return NextResponse.json({ records: [] }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = RecordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid record" }, { status: 400 });
    }
    const [row] = await db.insert(chronicleRecords).values(parsed.data).returning();
    return NextResponse.json({ record: row }, { status: 201 });
  } catch (err) {
    console.error("POST /api/chronicle error:", err);
    return NextResponse.json({ error: "Failed to save chronicle" }, { status: 500 });
  }
}
