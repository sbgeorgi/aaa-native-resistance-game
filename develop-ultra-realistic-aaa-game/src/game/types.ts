import type { WeaponId } from "@/lib/catalog";

export type QualityPreset = "auto" | "fps160" | "high" | "ultra";
export type WeatherMode = "clear" | "golden" | "breeze" | "storm" | "mist";
export type HeroId = "amana" | "araya";
export type GameMode = "title" | "playing" | "paused" | "victory" | "defeat";

export interface GameSettings {
  quality: QualityPreset;
  sound: boolean;
  volume: number;
  sensitivity: number;
  invertY: boolean;
  showFps: boolean;
  bloom: boolean;
  autoTimeCycle: boolean;
  fov: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: "auto",
  sound: true,
  volume: 65,
  sensitivity: 55,
  invertY: false,
  showFps: true,
  bloom: true,
  autoTimeCycle: true,
  fov: 62,
};

export interface InventorySlot {
  itemId: string;
  quantity: number;
  slotIndex: number;
}

export interface QuestState {
  questId: string;
  status: "available" | "active" | "completed";
  progress: number;
  target: number;
}

export interface WorldMarker {
  markerKey: string;
  kind: string;
}

export interface PlayerStats {
  enemiesDefeated: number;
  bossesSlain: number;
  shipsSeized: number;
  chestsOpened: number;
  spiritsCommuned: number;
  distanceTraveled: number;
  playSeconds: number;
}

export interface DialogueChoice {
  id: string;
  label: string;
  action: "close" | "heal" | "storage" | "craft" | "quest" | "trade_buy_salve" | "trade_buy_arrows" | "trade_sell_relic" | "lore" | "blessing";
  questId?: string;
}

export interface ActiveDialogue {
  npcId: string;
  name: string;
  role: string;
  islandName: string;
  text: string;
  accent: string;
  choices: DialogueChoice[];
}

export interface ToastNotice {
  id: number;
  text: string;
  kind: "loot" | "quest" | "info" | "warn" | "mythic" | "save";
  at: number;
}

export interface FloatingDamage {
  id: number;
  x: number; // screen %
  y: number; // screen %
  text: string;
  color: string;
  crit: boolean;
  at: number;
}

export interface RadarBlip {
  x: number;
  z: number;
  kind: "enemy" | "boss" | "ally" | "npc" | "ship" | "chest" | "shrine" | "spirit" | "quest" | "vault" | "waypoint";
  label?: string;
}

export interface BossBarInfo {
  name: string;
  title: string;
  hp: number;
  maxHp: number;
  color: string;
}

export interface HudSnapshot {
  mode: GameMode;
  loading: boolean;
  loadProgress: number;
  loadLabel: string;
  heroId: HeroId;
  heroName: string;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  spirit: number;
  maxSpirit: number;
  level: number;
  xp: number;
  xpNext: number;
  guanin: number;
  equippedWeapon: WeaponId;
  unlockedWeapons: WeaponId[];
  weaponTiers: Record<string, number>;
  ammoArrows: number;
  ammoShot: number;
  surgeCooldown: number; // 0..1 remaining
  dodgeCooldown: number; // 0..1 remaining
  spiritVision: boolean;
  shieldActive: boolean;
  buffLabel: string | null;
  aboardKind: "canoe" | "launch" | "caravel" | "galleon" | null;
  swimming: boolean;
  firstPerson: boolean;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  camYaw: number;
  speed: number;
  regionId: string;
  regionName: string;
  regionSubtitle: string;
  regionBanner: { title: string; subtitle: string; at: number } | null;
  timeOfDay: number;
  weather: WeatherMode;
  alertLevel: number; // 0..3 GTA-style combat heat
  fps: number;
  frameMs: number;
  drawCalls: number;
  effectiveQuality: string;
  prompt: { key: string; text: string; kind: string } | null;
  boss: BossBarInfo | null;
  activeQuestId: string;
  quests: QuestState[];
  backpack: InventorySlot[];
  storage: InventorySlot[];
  liberatedIslands: string[];
  awakenedShrines: string[];
  defeatedBosses: string[];
  discoveredCodex: string[];
  stats: PlayerStats;
  waypoint: { x: number; z: number; label: string } | null;
  blips: RadarBlip[];
  toasts: ToastNotice[];
  damages: FloatingDamage[];
  hitMarker: number; // timestamp
  hurtFlash: number; // 0..1
  dialogue: ActiveDialogue | null;
  pointerLocked: boolean;
  victory: boolean;
  nearVault: boolean;
  savedAt: number;
}
