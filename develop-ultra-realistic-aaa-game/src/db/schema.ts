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
  index,
} from "drizzle-orm/pg-core";

export const gameSaves = pgTable(
  "game_saves",
  {
    id: serial("id").primaryKey(),
    slotNumber: integer("slot_number").notNull().default(1),
    label: text("label").notNull().default("Sovereign Journey"),
    heroId: text("hero_id").notNull().default("amana"), // 'amana' | 'araya'
    heroName: text("hero_name").notNull().default("Amana"),
    posX: real("pos_x").notNull().default(-152),
    posY: real("pos_y").notNull().default(2.2),
    posZ: real("pos_z").notNull().default(178),
    yaw: real("yaw").notNull().default(0.4),
    hp: real("hp").notNull().default(120),
    maxHp: real("max_hp").notNull().default(120),
    stamina: real("stamina").notNull().default(100),
    maxStamina: real("max_stamina").notNull().default(100),
    spirit: real("spirit").notNull().default(40),
    maxSpirit: real("max_spirit").notNull().default(100),
    level: integer("level").notNull().default(1),
    xp: integer("xp").notNull().default(0),
    guanin: integer("guanin").notNull().default(35),
    equippedWeapon: text("equipped_weapon").notNull().default("tidecall"),
    unlockedWeapons: jsonb("unlocked_weapons").$type<string[]>().notNull().default(["tidecall", "macana", "azagaya", "bow", "dagger"]),
    weaponTiers: jsonb("weapon_tiers").$type<Record<string, number>>().notNull().default({}),
    liberatedIslands: jsonb("liberated_islands").$type<string[]>().notNull().default([]),
    awakenedShrines: jsonb("awakened_shrines").$type<string[]>().notNull().default([]),
    defeatedBosses: jsonb("defeated_bosses").$type<string[]>().notNull().default([]),
    discoveredCodex: jsonb("discovered_codex").$type<string[]>().notNull().default(["aroa_yara", "bohio", "tidecall"]),
    activeQuestId: text("active_quest_id").notNull().default("main_dawn"),
    timeOfDay: real("time_of_day").notNull().default(7.6),
    weather: text("weather").notNull().default("clear"),
    stats: jsonb("stats")
      .$type<{
        enemiesDefeated: number;
        bossesSlain: number;
        shipsSeized: number;
        chestsOpened: number;
        spiritsCommuned: number;
        distanceTraveled: number;
        playSeconds: number;
      }>()
      .notNull()
      .default({
        enemiesDefeated: 0,
        bossesSlain: 0,
        shipsSeized: 0,
        chestsOpened: 0,
        spiritsCommuned: 0,
        distanceTraveled: 0,
        playSeconds: 0,
      }),
    victory: boolean("victory").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("game_saves_slot_idx").on(t.slotNumber)]
);

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: serial("id").primaryKey(),
    saveId: integer("save_id")
      .notNull()
      .references(() => gameSaves.id, { onDelete: "cascade" }),
    container: text("container").notNull().default("backpack"), // 'backpack' | 'storage'
    itemId: text("item_id").notNull(),
    quantity: integer("quantity").notNull().default(1),
    slotIndex: integer("slot_index").notNull().default(0),
  },
  (t) => [
    index("inv_save_container_idx").on(t.saveId, t.container),
    uniqueIndex("inv_save_container_item_uidx").on(t.saveId, t.container, t.itemId),
  ]
);

export const questProgress = pgTable(
  "quest_progress",
  {
    id: serial("id").primaryKey(),
    saveId: integer("save_id")
      .notNull()
      .references(() => gameSaves.id, { onDelete: "cascade" }),
    questId: text("quest_id").notNull(),
    status: text("status").notNull().default("available"), // 'available' | 'active' | 'completed'
    progress: integer("progress").notNull().default(0),
    target: integer("target").notNull().default(1),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("quest_save_id_uidx").on(t.saveId, t.questId)]
);

export const worldMarkers = pgTable(
  "world_markers",
  {
    id: serial("id").primaryKey(),
    saveId: integer("save_id")
      .notNull()
      .references(() => gameSaves.id, { onDelete: "cascade" }),
    markerKey: text("marker_key").notNull(),
    kind: text("kind").notNull(), // 'chest' | 'relic' | 'cage' | 'spirit' | 'forage'
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("marker_save_key_uidx").on(t.saveId, t.markerKey)]
);

export const chronicleRecords = pgTable(
  "chronicle_records",
  {
    id: serial("id").primaryKey(),
    heroName: text("hero_name").notNull(),
    heroId: text("hero_id").notNull().default("amana"),
    title: text("title").notNull().default("Guardian of the Tides"),
    level: integer("level").notNull().default(1),
    islandsFreed: integer("islands_freed").notNull().default(0),
    bossesSlain: integer("bosses_slain").notNull().default(0),
    enemiesDefeated: integer("enemies_defeated").notNull().default(0),
    guanin: integer("guanin").notNull().default(0),
    playSeconds: integer("play_seconds").notNull().default(0),
    victory: boolean("victory").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("chronicle_score_idx").on(t.islandsFreed, t.bossesSlain, t.level)]
);

export type GameSaveRow = typeof gameSaves.$inferSelect;
export type InventoryItemRow = typeof inventoryItems.$inferSelect;
export type QuestProgressRow = typeof questProgress.$inferSelect;
export type WorldMarkerRow = typeof worldMarkers.$inferSelect;
export type ChronicleRecordRow = typeof chronicleRecords.$inferSelect;
