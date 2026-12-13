import { db } from "@/db";
import {
  chronicleEvents,
  inventoryItems,
  questProgress,
  saveSlots,
  type SaveWorldState,
} from "@/db/schema";
import {
  CODEX_ENTRIES,
  createStarterInventory,
  createStarterQuests,
  INITIAL_BOATS,
  WEAPONS,
} from "@/game/data";
import { DEFAULT_SETTINGS, type SaveSnapshot, type WeaponId } from "@/game/types";
import { desc, eq } from "drizzle-orm";

export function buildDefaultWorldState(): SaveWorldState {
  return {
    liberatedIslands: ["yara"],
    awakenedShrines: [],
    defeatedBosses: [],
    lootedChests: [],
    unlockedWeapons: WEAPONS.filter((w) => w.starter).map((w) => w.id),
    discoveredCodex: CODEX_ENTRIES.filter((c) => c.unlockedByDefault).map((c) => c.id),
    blessedSpirits: [],
    waypoint: { x: -282, z: 202, label: "Dawn Court of Atabey" },
    boats: INITIAL_BOATS.map((b) => ({ ...b })),
    stats: {
      enemiesDefeated: 0,
      bossesDefeated: 0,
      shipsCaptured: 0,
      itemsGathered: 0,
      distanceTraveled: 0,
      shrinesAwakened: 0,
      questsCompleted: 0,
    },
    settings: { ...DEFAULT_SETTINGS },
  };
}

export async function createNewSave(input: {
  slotName: string;
  heroName?: string;
  heroOutfit?: "amana" | "araya";
}): Promise<SaveSnapshot> {
  const heroName = (input.heroName || "Amana").trim().slice(0, 32) || "Amana";
  const slotName = (input.slotName || "Sovereign Journey").trim().slice(0, 48) || "Sovereign Journey";
  const heroOutfit = input.heroOutfit === "araya" ? "araya" : "amana";
  const worldState = buildDefaultWorldState();

  const [created] = await db
    .insert(saveSlots)
    .values({
      slotName,
      heroName,
      heroOutfit,
      currentIsland: "Yara",
      posX: -222,
      posY: 5,
      posZ: 248,
      yaw: -0.35,
      hp: 120,
      maxHp: 120,
      spirit: 100,
      maxSpirit: 100,
      stamina: 100,
      level: 1,
      xp: 0,
      guaninGold: 65,
      pearls: 6,
      equippedWeapon: "tidecall_staff",
      timeOfDay: 0.73,
      playtimeSeconds: 0,
      campaignComplete: false,
      worldState,
    })
    .returning();

  const starterInv = createStarterInventory();
  if (starterInv.length > 0) {
    await db.insert(inventoryItems).values(
      starterInv.map((item) => ({
        saveId: created.id,
        container: item.container,
        itemId: item.itemId,
        quantity: item.quantity,
        slotIndex: item.slotIndex,
        equipped: Boolean(item.equipped),
      }))
    );
  }

  const starterQuests = createStarterQuests();
  if (starterQuests.length > 0) {
    await db.insert(questProgress).values(
      starterQuests.map((q) => ({
        saveId: created.id,
        questId: q.questId,
        status: q.status,
        step: q.step,
        progress: q.progress,
        tracked: q.tracked,
      }))
    );
  }

  await db.insert(chronicleEvents).values({
    saveId: created.id,
    heroName,
    category: "journey",
    title: "The Watch Fires Kindle",
    detail: `${heroName} answered Cacique Agüey's call on the sunlit shores of Yara as foreign sails gathered beyond the reef.`,
    island: "Yara",
  });

  return (await loadSaveById(created.id))!;
}

export async function loadSaveById(id: number): Promise<SaveSnapshot | null> {
  const [slot] = await db.select().from(saveSlots).where(eq(saveSlots.id, id)).limit(1);
  if (!slot) return null;

  const [inv, quests, events] = await Promise.all([
    db.select().from(inventoryItems).where(eq(inventoryItems.saveId, id)),
    db.select().from(questProgress).where(eq(questProgress.saveId, id)),
    db
      .select()
      .from(chronicleEvents)
      .where(eq(chronicleEvents.saveId, id))
      .orderBy(desc(chronicleEvents.createdAt))
      .limit(30),
  ]);

  return {
    id: slot.id,
    slotName: slot.slotName,
    heroName: slot.heroName,
    heroOutfit: slot.heroOutfit === "araya" ? "araya" : "amana",
    currentIsland: slot.currentIsland,
    posX: slot.posX,
    posY: slot.posY,
    posZ: slot.posZ,
    yaw: slot.yaw,
    hp: slot.hp,
    maxHp: slot.maxHp,
    spirit: slot.spirit,
    maxSpirit: slot.maxSpirit,
    stamina: slot.stamina,
    level: slot.level,
    xp: slot.xp,
    guaninGold: slot.guaninGold,
    pearls: slot.pearls,
    equippedWeapon: slot.equippedWeapon as WeaponId,
    timeOfDay: slot.timeOfDay,
    playtimeSeconds: slot.playtimeSeconds,
    campaignComplete: slot.campaignComplete,
    worldState: {
      ...buildDefaultWorldState(),
      ...slot.worldState,
      unlockedWeapons: (slot.worldState.unlockedWeapons ?? ["tidecall_staff"]) as WeaponId[],
    },
    inventory: inv.map((i) => ({
      itemId: i.itemId,
      quantity: i.quantity,
      container: i.container as "backpack" | "vault" | "ship_hold",
      slotIndex: i.slotIndex,
      equipped: i.equipped,
    })),
    quests: quests.map((q) => ({
      questId: q.questId,
      status: q.status as "available" | "active" | "completed",
      step: q.step,
      progress: q.progress ?? {},
      tracked: q.tracked,
    })),
    chronicle: events.map((e) => ({
      id: e.id,
      category: e.category,
      title: e.title,
      detail: e.detail,
      island: e.island,
      createdAt: e.createdAt.toISOString(),
    })),
    updatedAt: slot.updatedAt.toISOString(),
  };
}

export async function ensureSeededSave(): Promise<void> {
  const existing = await db.select({ id: saveSlots.id }).from(saveSlots).limit(1);
  if (existing.length > 0) return;

  const demo = await createNewSave({
    slotName: "Chronicle I — Dawn of Resistance",
    heroName: "Amana",
    heroOutfit: "amana",
  });

  await db.insert(chronicleEvents).values([
    {
      saveId: demo.id,
      heroName: "Amana",
      category: "spirit",
      title: "Blessing of the Conch",
      detail: "Behique Caonabo entrusted the Royal Guamo Conch to summon the defenders of the six isles.",
      island: "Yara",
    },
  ]);
}
