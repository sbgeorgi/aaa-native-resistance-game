import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  jsonb,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type SaveWorldState = {
  liberatedIslands: string[];
  awakenedShrines: string[];
  defeatedBosses: string[];
  lootedChests: string[];
  unlockedWeapons: string[];
  discoveredCodex: string[];
  blessedSpirits: string[];
  waypoint: { x: number; z: number; label: string } | null;
  boats: Array<{
    id: string;
    kind: "canoe" | "launch" | "caravel" | "galleon";
    x: number;
    z: number;
    yaw: number;
    captured: boolean;
  }>;
  stats: {
    enemiesDefeated: number;
    bossesDefeated: number;
    shipsCaptured: number;
    itemsGathered: number;
    distanceTraveled: number;
    shrinesAwakened: number;
    questsCompleted: number;
  };
  settings?: {
    quality: "auto" | "ultra" | "high" | "performance";
    sound: boolean;
    volume: number;
    sensitivity: number;
    fov: number;
    showFps: boolean;
    timeLock: "cycle" | "dawn" | "noon" | "golden" | "dusk" | "night";
  };
};

export const saveSlots = pgTable("save_slots", {
  id: serial("id").primaryKey(),
  slotName: text("slot_name").notNull(),
  heroName: text("hero_name").notNull().default("Amana"),
  heroOutfit: text("hero_outfit").notNull().default("amana"), // 'amana' | 'araya'
  currentIsland: text("current_island").notNull().default("Yara"),
  posX: real("pos_x").notNull().default(-220),
  posY: real("pos_y").notNull().default(4),
  posZ: real("pos_z").notNull().default(240),
  yaw: real("yaw").notNull().default(0.4),
  hp: integer("hp").notNull().default(120),
  maxHp: integer("max_hp").notNull().default(120),
  spirit: integer("spirit").notNull().default(100),
  maxSpirit: integer("max_spirit").notNull().default(100),
  stamina: integer("stamina").notNull().default(100),
  level: integer("level").notNull().default(1),
  xp: integer("xp").notNull().default(0),
  guaninGold: integer("guanin_gold").notNull().default(45),
  pearls: integer("pearls").notNull().default(6),
  equippedWeapon: text("equipped_weapon").notNull().default("tidecall_staff"),
  timeOfDay: real("time_of_day").notNull().default(0.72), // golden hour default
  playtimeSeconds: integer("playtime_seconds").notNull().default(0),
  campaignComplete: boolean("campaign_complete").notNull().default(false),
  worldState: jsonb("world_state").$type<SaveWorldState>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: serial("id").primaryKey(),
    saveId: integer("save_id")
      .notNull()
      .references(() => saveSlots.id, { onDelete: "cascade" }),
    container: text("container").notNull(), // 'backpack' | 'vault' | 'ship_hold'
    itemId: text("item_id").notNull(),
    quantity: integer("quantity").notNull().default(1),
    slotIndex: integer("slot_index").notNull().default(0),
    equipped: boolean("equipped").notNull().default(false),
  },
  (table) => [
    uniqueIndex("inv_save_container_item_idx").on(
      table.saveId,
      table.container,
      table.itemId
    ),
  ]
);

export const questProgress = pgTable(
  "quest_progress",
  {
    id: serial("id").primaryKey(),
    saveId: integer("save_id")
      .notNull()
      .references(() => saveSlots.id, { onDelete: "cascade" }),
    questId: text("quest_id").notNull(),
    status: text("status").notNull().default("available"), // 'available' | 'active' | 'completed'
    step: integer("step").notNull().default(0),
    progress: jsonb("progress").$type<Record<string, number>>().notNull().default({}),
    tracked: boolean("tracked").notNull().default(false),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("quest_save_quest_idx").on(table.saveId, table.questId)]
);

export const chronicleEvents = pgTable("chronicle_events", {
  id: serial("id").primaryKey(),
  saveId: integer("save_id")
    .notNull()
    .references(() => saveSlots.id, { onDelete: "cascade" }),
  heroName: text("hero_name").notNull(),
  category: text("category").notNull(), // 'liberation' | 'shrine' | 'boss' | 'quest' | 'spirit' | 'naval' | 'journey'
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  island: text("island").notNull().default("Yara"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type SaveSlotRow = typeof saveSlots.$inferSelect;
export type InventoryItemRow = typeof inventoryItems.$inferSelect;
export type QuestProgressRow = typeof questProgress.$inferSelect;
export type ChronicleEventRow = typeof chronicleEvents.$inferSelect;
