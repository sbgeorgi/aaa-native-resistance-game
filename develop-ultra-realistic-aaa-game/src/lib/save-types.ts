import { z } from "zod";

export const InventoryEntrySchema = z.object({
  itemId: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(999),
  slotIndex: z.number().int().min(0).max(128).default(0),
});

export const QuestEntrySchema = z.object({
  questId: z.string().min(1).max(64),
  status: z.enum(["available", "active", "completed"]),
  progress: z.number().int().min(0).max(9999),
  target: z.number().int().min(1).max(9999),
});

export const MarkerEntrySchema = z.object({
  markerKey: z.string().min(1).max(128),
  kind: z.string().min(1).max(32),
});

export const StatsSchema = z.object({
  enemiesDefeated: z.number().int().min(0).default(0),
  bossesSlain: z.number().int().min(0).default(0),
  shipsSeized: z.number().int().min(0).default(0),
  chestsOpened: z.number().int().min(0).default(0),
  spiritsCommuned: z.number().int().min(0).default(0),
  distanceTraveled: z.number().min(0).default(0),
  playSeconds: z.number().min(0).default(0),
});

export const SavePayloadSchema = z.object({
  label: z.string().min(1).max(80).optional(),
  heroId: z.enum(["amana", "araya"]),
  heroName: z.string().min(1).max(40),
  posX: z.number().finite(),
  posY: z.number().finite(),
  posZ: z.number().finite(),
  yaw: z.number().finite(),
  hp: z.number().finite().min(0),
  maxHp: z.number().finite().min(1),
  stamina: z.number().finite().min(0),
  maxStamina: z.number().finite().min(1),
  spirit: z.number().finite().min(0),
  maxSpirit: z.number().finite().min(1),
  level: z.number().int().min(1).max(100),
  xp: z.number().int().min(0),
  guanin: z.number().int().min(0),
  equippedWeapon: z.string().min(1).max(32),
  unlockedWeapons: z.array(z.string().min(1).max(32)),
  weaponTiers: z.record(z.string(), z.number().int().min(0).max(10)),
  liberatedIslands: z.array(z.string().min(1).max(40)),
  awakenedShrines: z.array(z.string().min(1).max(40)),
  defeatedBosses: z.array(z.string().min(1).max(60)),
  discoveredCodex: z.array(z.string().min(1).max(60)),
  activeQuestId: z.string().min(1).max(64),
  timeOfDay: z.number().finite().min(0).max(24),
  weather: z.enum(["clear", "golden", "breeze", "storm", "mist"]),
  stats: StatsSchema,
  victory: z.boolean().default(false),
  backpack: z.array(InventoryEntrySchema),
  storage: z.array(InventoryEntrySchema),
  quests: z.array(QuestEntrySchema),
  markers: z.array(MarkerEntrySchema),
});

export type SavePayload = z.infer<typeof SavePayloadSchema>;

export interface SaveSummary {
  id: number;
  slotNumber: number;
  label: string;
  heroId: string;
  heroName: string;
  level: number;
  guanin: number;
  liberatedCount: number;
  shrinesCount: number;
  bossesCount: number;
  victory: boolean;
  playSeconds: number;
  updatedAt: string;
}

export interface FullSave extends SavePayload {
  id: number;
  slotNumber: number;
  updatedAt: string;
}
