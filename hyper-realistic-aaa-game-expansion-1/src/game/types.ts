export type Vec2 = { x: number; z: number };

export type QualityPreset = "auto" | "ultra" | "high" | "performance";
export type TimeLock = "cycle" | "dawn" | "noon" | "golden" | "dusk" | "night";
export type ContainerType = "backpack" | "vault" | "ship_hold";
export type ItemCategory = "weapon" | "consumable" | "material" | "relic" | "quest";
export type ItemRarity = "common" | "uncommon" | "rare" | "mythic";
export type WeaponId =
  | "tidecall_staff"
  | "macana_club"
  | "azagaya_spear"
  | "guayacan_bow"
  | "atlatl_sling"
  | "toledo_sabre";

export type EnemyArchetype =
  | "rodelero"
  | "arquebusier"
  | "halberdier"
  | "mabuya"
  | "boss_salazar"
  | "boss_toribio"
  | "boss_vargas"
  | "boss_zemi";

export type VesselKind = "canoe" | "launch" | "caravel" | "galleon";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  slot: number; // 1..6
  kind: "melee" | "ranged" | "magic";
  damage: number;
  range: number;
  cooldown: number;
  spiritCost: number;
  staminaCost: number;
  projectileSpeed?: number;
  splashRadius?: number;
  accent: string;
  summary: string;
  history: string;
  starter: boolean;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: ItemRarity;
  weight: number;
  maxStack: number;
  valueGold: number;
  valuePearls?: number;
  icon: string;
  accent: string;
  description: string;
  lore: string;
  effect?: {
    healHp?: number;
    restoreSpirit?: number;
    restoreStamina?: number;
    buffDamage?: number;
    buffDuration?: number;
    unlockWeapon?: WeaponId;
  };
}

export interface CraftRecipe {
  id: string;
  name: string;
  outputId: string;
  outputQty: number;
  ingredients: Array<{ itemId: string; qty: number }>;
  station: "any" | "fire" | "weaver" | "smith";
  description: string;
}

export interface QuestObjective {
  id: string;
  label: string;
  target: number;
  kind:
    | "talk"
    | "defeat_enemy"
    | "defeat_boss"
    | "liberate"
    | "awaken_shrine"
    | "collect"
    | "bless_spirit"
    | "capture_ship"
    | "visit";
  ref?: string;
}

export interface QuestDef {
  id: string;
  title: string;
  giverId: string;
  island: string;
  category: "main" | "side" | "spiritual" | "naval";
  summary: string;
  story: string;
  objectives: QuestObjective[];
  rewards: {
    xp: number;
    gold: number;
    pearls?: number;
    items?: Array<{ itemId: string; qty: number }>;
    unlockWeapon?: WeaponId;
  };
  waypoint: Vec2;
  prerequisite?: string;
  autoStart?: boolean;
}

export interface NpcDef {
  id: string;
  name: string;
  role: string;
  island: string;
  x: number;
  z: number;
  yaw: number;
  outfit: "villager" | "islander" | "elder" | "shaman" | "warrior";
  accent: string;
  greeting: string;
  loreLines: string[];
  services: Array<"quest" | "storage" | "trade" | "craft" | "heal" | "blessing">;
  shopItems?: string[];
}

export interface IslandDef {
  id: string;
  name: string;
  subtitle: string;
  biome: "palm_coast" | "rainforest" | "volcanic" | "highland" | "atoll" | "fortress";
  x: number;
  z: number;
  radius: number;
  peakHeight: number;
  seed: number;
  shrineName: string;
  shrineOffset: Vec2;
  dockOffset: Vec2;
  dockYaw: number;
  villageOffset: Vec2;
  storageOffset: Vec2;
  lore: string;
  faction: "ally" | "contested" | "occupied";
  bossId?: EnemyArchetype;
  bossName?: string;
  spiritId?: string;
  color: string;
}

export interface CodexEntry {
  id: string;
  title: string;
  category: "islands" | "heritage" | "spirits" | "wildlife" | "weapons" | "villains";
  subtitle: string;
  body: string;
  accent: string;
  unlockedByDefault?: boolean;
}

export interface InventoryEntry {
  itemId: string;
  quantity: number;
  container: ContainerType;
  slotIndex: number;
  equipped?: boolean;
}

export interface QuestState {
  questId: string;
  status: "available" | "active" | "completed";
  step: number;
  progress: Record<string, number>;
  tracked: boolean;
}

export interface GameSettings {
  quality: QualityPreset;
  sound: boolean;
  volume: number;
  sensitivity: number;
  fov: number;
  showFps: boolean;
  timeLock: TimeLock;
}

export interface SaveSnapshot {
  id: number;
  slotName: string;
  heroName: string;
  heroOutfit: "amana" | "araya";
  currentIsland: string;
  posX: number;
  posY: number;
  posZ: number;
  yaw: number;
  hp: number;
  maxHp: number;
  spirit: number;
  maxSpirit: number;
  stamina: number;
  level: number;
  xp: number;
  guaninGold: number;
  pearls: number;
  equippedWeapon: WeaponId;
  timeOfDay: number;
  playtimeSeconds: number;
  campaignComplete: boolean;
  worldState: {
    liberatedIslands: string[];
    awakenedShrines: string[];
    defeatedBosses: string[];
    lootedChests: string[];
    unlockedWeapons: WeaponId[];
    discoveredCodex: string[];
    blessedSpirits: string[];
    waypoint: { x: number; z: number; label: string } | null;
    boats: Array<{
      id: string;
      kind: VesselKind;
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
    settings?: GameSettings;
  };
  inventory: InventoryEntry[];
  quests: QuestState[];
  chronicle?: Array<{
    id?: number;
    category: string;
    title: string;
    detail: string;
    island: string;
    createdAt?: string;
  }>;
  updatedAt?: string;
}

export interface HudPrompt {
  key: string;
  label: string;
  sublabel?: string;
  kind: "npc" | "boat" | "shrine" | "chest" | "storage" | "spirit" | "stall" | "pickup" | "cannon";
}

export interface HudBoss {
  name: string;
  title: string;
  hp: number;
  maxHp: number;
  accent: string;
}

export interface HudNotification {
  id: number;
  title: string;
  detail?: string;
  tone: "gold" | "aqua" | "crimson" | "emerald" | "violet";
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  spirit: number;
  maxSpirit: number;
  stamina: number;
  maxStamina: number;
  level: number;
  xp: number;
  xpNext: number;
  gold: number;
  pearls: number;
  equippedWeapon: WeaponId;
  unlockedWeapons: WeaponId[];
  weaponCooldown: number;
  sunburstCd: number;
  sunburstMaxCd: number;
  conchCd: number;
  conchMaxCd: number;
  shieldActive: number;
  chargeRatio: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  cameraYaw: number;
  speed: number;
  aboard: { id: string; kind: VesselKind; speed: number } | null;
  swimming: boolean;
  firstPerson: boolean;
  currentIsland: string;
  timeOfDay: number;
  timeLabel: string;
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  effectiveQuality: string;
  prompt: HudPrompt | null;
  boss: HudBoss | null;
  damageFlash: number;
  hitMarker: number;
  waypoint: { x: number; z: number; label: string } | null;
  trackedQuest: {
    id: string;
    title: string;
    objectives: Array<{ label: string; current: number; target: number; done: boolean }>;
  } | null;
  liberatedCount: number;
  totalIslands: number;
  shrinesCount: number;
  nearbyEnemies: Array<{ x: number; z: number; boss: boolean }>;
  nearbyAllies: Array<{ x: number; z: number; role: string }>;
  nearbyBoats: Array<{ x: number; z: number; kind: VesselKind; captured: boolean }>;
  nearbyChests: Array<{ x: number; z: number }>;
  nearbySpirits: Array<{ x: number; z: number; blessed: boolean }>;
  compassMarkers: Array<{
    id: string;
    label: string;
    bearing: number;
    distance: number;
    kind: "waypoint" | "island" | "shrine" | "boss" | "quest" | "spirit";
    color: string;
  }>;
  banner: { title: string; subtitle: string; tone: "gold" | "aqua" | "crimson" } | null;
  nearStorage: boolean;
  nearCraft: boolean;
  campaignComplete: boolean;
  saving: boolean;
  lastSavedAt: number | null;
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: "auto",
  sound: true,
  volume: 65,
  sensitivity: 55,
  fov: 62,
  showFps: true,
  timeLock: "golden",
};
