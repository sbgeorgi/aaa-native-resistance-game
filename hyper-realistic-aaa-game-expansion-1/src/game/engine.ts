import * as T from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { cloneArayaNode, loadGameAssets, type GameAssets } from "./assets";
import {
  CODEX_ENTRIES,
  getTimeLabel,
  INITIAL_BOATS,
  ISLAND_MAP,
  ISLANDS,
  ITEM_MAP,
  NPCS,
  QUEST_MAP,
  RECIPES,
  WEAPON_MAP,
  WEAPONS,
  WORLD_HALF,
  xpForLevel,
} from "./data";
import {
  createArayaRig,
  createSpiritEntity,
  createTidebornRig,
  type CharacterRig,
} from "./meshes";
import { createAtmosphere, type AtmosphereSystem } from "./ocean";
import { SoundEngine } from "./sound";
import {
  angleDelta,
  buildBathymetryTexture,
  buildIslandMesh,
  buildSkerriesMesh,
  clamp,
  createTerrainMaterial,
  getNearestIsland,
  getTerrainHeight,
  lerp,
  makeRng,
  TAU,
} from "./terrain";
import {
  DEFAULT_SETTINGS,
  type ContainerType,
  type EnemyArchetype,
  type GameSettings,
  type HudNotification,
  type HudPrompt,
  type HudSnapshot,
  type InventoryEntry,
  type NpcDef,
  type QuestState,
  type SaveSnapshot,
  type VesselKind,
  type WeaponId,
} from "./types";
import { buildWorldDetails, type BuiltWorld } from "./worldBuilder";

interface EnemyEntity {
  id: string;
  islandId: string;
  archetype: EnemyArchetype;
  name: string;
  title?: string;
  boss: boolean;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  range: number;
  atkCd: number;
  atkAnim: number;
  hurt: number;
  dead: number;
  alive: boolean;
  rig?: CharacterRig;
  spiritMesh?: T.Group;
  hpBar?: T.Sprite;
}

interface AllyEntity {
  id: string;
  islandId: string;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  yaw: number;
  hp: number;
  maxHp: number;
  atkCd: number;
  atkAnim: number;
  rig: CharacterRig;
}

interface NpcEntity {
  def: NpcDef;
  rig: CharacterRig;
  marker: T.Sprite;
  y: number;
}

interface SpiritNpc {
  id: "ciguapa" | "guije" | "zemi_guardian";
  name: string;
  islandId: string;
  x: number;
  y: number;
  z: number;
  mesh: T.Group;
  blessed: boolean;
  rewardItem: string;
  codexId: string;
}

interface BoatEntity {
  id: string;
  kind: VesselKind;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  captured: boolean;
  mesh: T.Object3D;
  maxSpeed: number;
  turnRate: number;
  seatY: number;
  keelScale: number;
}

interface Projectile {
  mesh: T.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  damage: number;
  splash: number;
  fromPlayer: boolean;
  gravity: number;
  color: number;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  r: number;
  g: number;
  b: number;
}

interface ShockRing {
  mesh: T.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

export interface EngineCallbacks {
  onHud: (snap: HudSnapshot) => void;
  onNotify: (n: HudNotification) => void;
  onOpenNpc: (npc: NpcDef) => void;
  onOpenStorage: (tab?: "backpack" | "vault" | "ship_hold" | "craft") => void;
  onToggleOverlay: (which: "map" | "inventory" | "quests" | "pause") => void;
  onStateSync: (data: {
    inventory: InventoryEntry[];
    quests: QuestState[];
    gold: number;
    pearls: number;
    unlockedWeapons: WeaponId[];
    discoveredCodex: string[];
    liberatedIslands: string[];
    awakenedShrines: string[];
    defeatedBosses: string[];
    blessedSpirits: string[];
    stats: SaveSnapshot["worldState"]["stats"];
    settings: GameSettings;
  }) => void;
  onSaveRequest: (snapshot: SaveSnapshot, newEvents: Array<{ category: string; title: string; detail: string; island: string }>) => Promise<void>;
  onProgress?: (ratio: number, label: string) => void;
  onReady?: () => void;
}

export class SovereignEngine {
  private container: HTMLElement;
  private cb: EngineCallbacks;
  private renderer!: T.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene!: T.Scene;
  private camera!: T.PerspectiveCamera;
  private assets!: GameAssets;
  private atmo!: AtmosphereSystem;
  private world!: BuiltWorld;
  private sound = new SoundEngine();

  private playerRig!: CharacterRig;
  private shieldMesh!: T.Mesh;
  private saveMeta!: { id: number; slotName: string; heroName: string; heroOutfit: "amana" | "araya" };

  // Player state
  private px = -222;
  private py = 5;
  private pz = 248;
  private pvx = 0;
  private pvy = 0;
  private pvz = 0;
  private pYaw = -0.35;
  private camYaw = -0.35;
  private camPitch = 0.28;
  private camDist = 8.2;
  private firstPerson = false;
  private grounded = false;
  private swimming = false;
  private aboard: BoatEntity | null = null;

  private hp = 120;
  private maxHp = 120;
  private spirit = 100;
  private maxSpirit = 100;
  private stamina = 100;
  private maxStamina = 100;
  private level = 1;
  private xp = 0;
  private gold = 65;
  private pearls = 6;
  private equippedWeapon: WeaponId = "tidecall_staff";
  private unlockedWeapons = new Set<WeaponId>(["tidecall_staff", "macana_club", "azagaya_spear", "guayacan_bow"]);
  private weaponCd = 0;
  private atkAnim = 0;
  private atkKind: "melee" | "ranged" | "magic" = "magic";
  private charge = 0;
  private sunburstCd = 0;
  private readonly sunburstMaxCd = 9;
  private conchCd = 0;
  private readonly conchMaxCd = 14;
  private shieldTimer = 0;
  private buffDamage = 1;
  private buffTimer = 0;
  private damageFlash = 0;
  private hitMarker = 0;
  private hurtAnim = 0;
  private shake = 0;
  private stepTimer = 0;

  // World progression
  private liberated = new Set<string>(["yara"]);
  private awakened = new Set<string>();
  private defeatedBosses = new Set<string>();
  private lootedChests = new Set<string>();
  private discoveredCodex = new Set<string>();
  private blessedSpirits = new Set<string>();
  private waypoint: { x: number; z: number; label: string } | null = null;
  private inventory: InventoryEntry[] = [];
  private quests: QuestState[] = [];
  private stats: SaveSnapshot["worldState"]["stats"] = {
    enemiesDefeated: 0,
    bossesDefeated: 0,
    shipsCaptured: 0,
    itemsGathered: 0,
    distanceTraveled: 0,
    shrinesAwakened: 0,
    questsCompleted: 0,
  };
  private pendingEvents: Array<{ category: string; title: string; detail: string; island: string }> = [];
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private timeOfDay = 0.73;
  private playtime = 0;
  private campaignComplete = false;
  private currentIsland = "Yara";
  private lastIslandId = "yara";
  private banner: { title: string; subtitle: string; tone: "gold" | "aqua" | "crimson"; timer: number } | null = null;

  // Entities
  private enemies: EnemyEntity[] = [];
  private allies: AllyEntity[] = [];
  private npcs: NpcEntity[] = [];
  private spirits: SpiritNpc[] = [];
  private boats: BoatEntity[] = [];
  private projectiles: Projectile[] = [];
  private rings: ShockRing[] = [];
  private particles: Particle[] = [];
  private particlePoints!: T.Points;
  private readonly maxParticles = 360;

  // Input
  private keys = new Set<string>();
  private mouseDown = false;
  private dragging = false;
  private dragDist = 0;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private paused = false;
  private inputBlocked = false;
  private titleOrbit = false;
  private touchMove = { x: 0, y: 0 };

  // Loop & perf
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private saveTimer = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fps = 60;
  private frameMs = 16.6;
  private effectiveQuality = "High";
  private saving = false;
  private lastSavedAt: number | null = null;
  private notifSeq = 1;
  private disposed = false;
  private currentPrompt: { prompt: HudPrompt; action: () => void } | null = null;

  // Scratch vectors (zero GC in loop)
  private tmpVec = new T.Vector3();
  private camPos = new T.Vector3();
  private camLook = new T.Vector3();

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.cb = callbacks;
  }

  async init(initialSave: SaveSnapshot) {
    this.applySaveData(initialSave);

    // Renderer configured for maximum fidelity + high refresh (160 FPS capable)
    this.renderer = new T.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      stencil: false,
    });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.setSize(this.container.clientWidth || window.innerWidth, this.container.clientHeight || window.innerHeight);
    this.container.innerHTML = "";
    this.container.appendChild(this.renderer.domElement);

    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(
      this.settings.fov,
      (this.container.clientWidth || window.innerWidth) / Math.max(1, this.container.clientHeight || window.innerHeight),
      0.25,
      2600
    );

    // Load combined Blender-MCP GLB models & PBR textures
    this.assets = await loadGameAssets((r, lbl) => this.cb.onProgress?.(r * 0.72, lbl));
    if (this.disposed) return;

    this.cb.onProgress?.(0.76, "Sculpting 6-island archipelago…");
    const depthTex = buildBathymetryTexture(512);
    this.atmo = createAtmosphere(this.scene, this.renderer, this.assets.textures, depthTex);

    const terrainMat = createTerrainMaterial({
      sand: this.assets.textures.sand,
      grass: this.assets.textures.grass,
      rock: this.assets.textures.rock,
      volcanic: this.assets.textures.volcanic,
      stoneTemple: this.assets.textures.stoneTemple,
      sandBump: this.assets.textures.sandBump,
    });
    for (const isl of ISLANDS) {
      this.scene.add(buildIslandMesh(isl, terrainMat, 108));
    }
    this.scene.add(buildSkerriesMesh(terrainMat));

    this.cb.onProgress?.(0.86, "Raising villages, temples & Fortaleza del Sol…");
    this.world = buildWorldDetails(this.scene, this.assets, this.lootedChests, this.awakened);

    this.cb.onProgress?.(0.92, "Summoning spirits, fleet & defenders…");
    this.buildParticles();
    this.spawnPlayer();
    this.spawnBoats(initialSave.worldState.boats);
    this.spawnNpcs();
    this.spawnSpirits();
    this.spawnEnemiesAndAllies();

    this.applyQuality(this.settings.quality);
    this.sound.setConfig(this.settings.sound, this.settings.volume);
    this.bindEvents();

    // Snap camera immediately behind player
    this.py = Math.max(0.2, getTerrainHeight(this.px, this.pz));
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.camPos.set(this.px - Math.sin(this.camYaw) * 9, this.py + 4.5, this.pz - Math.cos(this.camYaw) * 9);
    this.camera.position.copy(this.camPos);

    this.syncUiState();
    this.cb.onProgress?.(1, "Entering the Sovereign Isles…");
    this.cb.onReady?.();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private applySaveData(s: SaveSnapshot) {
    this.saveMeta = { id: s.id, slotName: s.slotName, heroName: s.heroName, heroOutfit: s.heroOutfit };
    this.px = s.posX;
    this.py = s.posY;
    this.pz = s.posZ;
    this.pYaw = s.yaw;
    this.camYaw = s.yaw;
    this.hp = s.hp;
    this.maxHp = s.maxHp;
    this.spirit = s.spirit;
    this.maxSpirit = s.maxSpirit;
    this.stamina = s.stamina;
    this.level = s.level;
    this.xp = s.xp;
    this.gold = s.guaninGold;
    this.pearls = s.pearls;
    this.equippedWeapon = s.equippedWeapon || "tidecall_staff";
    this.timeOfDay = s.timeOfDay ?? 0.73;
    this.playtime = s.playtimeSeconds ?? 0;
    this.campaignComplete = s.campaignComplete;
    this.currentIsland = s.currentIsland || "Yara";
    this.liberated = new Set(s.worldState.liberatedIslands ?? ["yara"]);
    this.awakened = new Set(s.worldState.awakenedShrines ?? []);
    this.defeatedBosses = new Set(s.worldState.defeatedBosses ?? []);
    this.lootedChests = new Set(s.worldState.lootedChests ?? []);
    this.unlockedWeapons = new Set((s.worldState.unlockedWeapons ?? ["tidecall_staff", "macana_club", "azagaya_spear", "guayacan_bow"]) as WeaponId[]);
    this.discoveredCodex = new Set(s.worldState.discoveredCodex ?? CODEX_ENTRIES.filter((c) => c.unlockedByDefault).map((c) => c.id));
    this.blessedSpirits = new Set(s.worldState.blessedSpirits ?? []);
    this.waypoint = s.worldState.waypoint ?? null;
    this.stats = { ...this.stats, ...(s.worldState.stats ?? {}) };
    if (s.worldState.settings) this.settings = { ...DEFAULT_SETTINGS, ...s.worldState.settings };
    this.inventory = s.inventory.map((i) => ({ ...i }));
    this.quests = s.quests.map((q) => ({ ...q, progress: { ...q.progress } }));
  }

  private spawnPlayer() {
    this.playerRig =
      this.saveMeta.heroOutfit === "araya"
        ? createArayaRig(this.assets, "hero", 1.06)
        : createTidebornRig(this.assets, "amana", 1.08);
    this.playerRig.setWeapon(this.equippedWeapon);
    this.scene.add(this.playerRig.root);

    this.shieldMesh = new T.Mesh(
      new T.SphereGeometry(1.55, 20, 16),
      new T.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0,
        wireframe: false,
        blending: T.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.shieldMesh.position.y = 1.15;
    this.playerRig.root.add(this.shieldMesh);
  }

  private spawnBoats(savedBoats: SaveSnapshot["worldState"]["boats"]) {
    const list = savedBoats && savedBoats.length > 0 ? savedBoats : INITIAL_BOATS;
    for (const b of list) {
      let mesh: T.Object3D;
      let maxSpeed = 16;
      let turnRate = 1.6;
      let seatY = 0.8;
      let keelScale = 0.45;

      if (b.kind === "canoe") {
        mesh = this.assets.tideborn.canoe.clone(true);
        mesh.scale.setScalar(1.25);
        maxSpeed = 18;
        turnRate = 2.0;
        seatY = 0.65;
        keelScale = 0.42;
      } else if (b.kind === "launch") {
        mesh = this.assets.tideborn.launch.clone(true);
        mesh.scale.setScalar(1.3);
        maxSpeed = 22;
        turnRate = 1.65;
        seatY = 1.0;
        keelScale = 0.62;
      } else if (b.kind === "galleon") {
        mesh = cloneArayaNode(this.assets, "galleon");
        mesh.scale.setScalar(1.35);
        maxSpeed = 26;
        turnRate = 0.95;
        seatY = 3.2;
        keelScale = 1.35;
      } else {
        // Caravel with LOD for crisp 160 FPS at sea
        const lod = new T.LOD();
        const hi = this.assets.tideborn.caravel.clone(true);
        const lo = this.assets.tideborn["caravel-lod"].clone(true);
        lod.addLevel(hi, 0);
        lod.addLevel(lo, 190);
        mesh = lod;
        maxSpeed = 25;
        turnRate = 1.15;
        seatY = 2.8;
        keelScale = 1.1;
      }

      // Wrap in pivot rotated PI so -Z authored prows face +Z (our forward yaw)
      const pivot = new T.Group();
      mesh.rotation.y = Math.PI;
      pivot.add(mesh);
      pivot.position.set(b.x, 0.1, b.z);
      pivot.rotation.y = b.yaw;
      this.scene.add(pivot);
      mesh = pivot;
      this.boats.push({
        id: b.id,
        kind: b.kind,
        x: b.x,
        z: b.z,
        yaw: b.yaw,
        speed: 0,
        captured: b.captured,
        mesh,
        maxSpeed,
        turnRate,
        seatY,
        keelScale,
      });
    }
  }

  private spawnNpcs() {
    for (const def of NPCS) {
      const rig =
        def.outfit === "islander" || def.outfit === "elder"
          ? createArayaRig(this.assets, "islander", 1.04)
          : createTidebornRig(this.assets, "villager", 1.04);
      const y = Math.max(0.4, getTerrainHeight(def.x, def.z));
      rig.root.position.set(def.x, y, def.z);
      rig.root.rotation.y = def.yaw;
      if (def.outfit === "warrior") rig.setWeapon("azagaya_spear");
      if (def.outfit === "shaman") rig.setWeapon("tidecall_staff");
      this.scene.add(rig.root);

      const marker = new T.Sprite(
        new T.SpriteMaterial({
          map: this.assets.textures.glowSharp,
          color: new T.Color(def.accent),
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        })
      );
      marker.scale.setScalar(1.05);
      marker.position.set(def.x, y + 2.85, def.z);
      this.scene.add(marker);
      this.npcs.push({ def, rig, marker, y });
    }
  }

  private spawnSpirits() {
    const defs: Array<{
      id: "ciguapa" | "guije" | "zemi_guardian";
      name: string;
      islandId: string;
      x: number;
      z: number;
      rewardItem: string;
      codexId: string;
    }> = [
      {
        id: "ciguapa",
        name: "The Ciguapa",
        islandId: "aroa",
        x: -468,
        z: -195,
        rewardItem: "ciguapa_feather",
        codexId: "codex_ciguapa",
      },
      {
        id: "guije",
        name: "The Güije",
        islandId: "guani",
        x: 506,
        z: -102,
        rewardItem: "guije_pearl",
        codexId: "codex_guije",
      },
      {
        id: "zemi_guardian",
        name: "Zemí Colossus of Yúcahu",
        islandId: "maruva",
        x: 56,
        z: -88,
        rewardItem: "zemi_yucahu",
        codexId: "codex_zemi",
      },
    ];
    for (const d of defs) {
      const mesh = createSpiritEntity(d.id, this.assets.textures.glow, this.assets.materials.stoneTemple);
      const y = Math.max(0.2, getTerrainHeight(d.x, d.z));
      mesh.position.set(d.x, y, d.z);
      this.scene.add(mesh);
      this.spirits.push({
        ...d,
        y,
        mesh,
        blessed: this.blessedSpirits.has(d.id),
      });
    }
  }

  private spawnEnemiesAndAllies() {
    const rng = makeRng(9001);

    const makeEnemy = (
      id: string,
      islandId: string,
      archetype: EnemyArchetype,
      x: number,
      z: number
    ) => {
      const y = Math.max(0.3, getTerrainHeight(x, z));
      const spec = {
        rodelero: { name: "Rodelero", hp: 70, spd: 4.8, dmg: 11, rng: 2.6, boss: false, scale: 1.04, wpn: "toledo_sabre" as WeaponId },
        arquebusier: { name: "Arquebusier", hp: 58, spd: 3.9, dmg: 14, rng: 24, boss: false, scale: 1.02, wpn: "atlatl_sling" as WeaponId },
        halberdier: { name: "Halberdier", hp: 115, spd: 4.1, dmg: 18, rng: 3.4, boss: false, scale: 1.18, wpn: "azagaya_spear" as WeaponId },
        mabuya: { name: "Mabuya Shade", hp: 90, spd: 5.8, dmg: 15, rng: 3.1, boss: false, scale: 1.0, wpn: null },
        boss_salazar: { name: "Captain Mateo Salazar", title: "Vanguard of Itana", hp: 340, spd: 5.6, dmg: 24, rng: 3.6, boss: true, scale: 1.32, wpn: "toledo_sabre" as WeaponId },
        boss_toribio: { name: "Inquisitor Fray Toribio", title: "Plunderer of Maruva", hp: 310, spd: 4.6, dmg: 22, rng: 18, boss: true, scale: 1.28, wpn: "tidecall_staff" as WeaponId },
        boss_vargas: { name: "Admiral Don Rodrigo de Vargas", title: "Governor of Fortaleza del Sol", hp: 520, spd: 5.4, dmg: 30, rng: 4.2, boss: true, scale: 1.45, wpn: "toledo_sabre" as WeaponId },
        boss_zemi: { name: "Awakened Zemí", title: "Ancient Guardian", hp: 400, spd: 3.5, dmg: 26, rng: 4.0, boss: true, scale: 1.2, wpn: null },
      }[archetype];

      let rig: CharacterRig | undefined;
      let spiritMesh: T.Group | undefined;
      if (archetype === "mabuya") {
        spiritMesh = createSpiritEntity("mabuya", this.assets.textures.glow);
        spiritMesh.position.set(x, y, z);
        this.scene.add(spiritMesh);
      } else {
        rig =
          archetype === "rodelero" && rng() > 0.5
            ? createArayaRig(this.assets, "invader", 1.06)
            : createTidebornRig(this.assets, "expedition", spec.scale, archetype);
        if (spec.wpn) rig.setWeapon(spec.wpn);
        rig.root.position.set(x, y, z);
        this.scene.add(rig.root);
      }

      const e: EnemyEntity = {
        id,
        islandId,
        archetype,
        name: spec.name,
        title: "title" in spec ? spec.title : undefined,
        boss: spec.boss,
        x,
        y,
        z,
        homeX: x,
        homeZ: z,
        yaw: rng() * TAU,
        hp: spec.hp,
        maxHp: spec.hp,
        speed: spec.spd,
        damage: spec.dmg,
        range: spec.rng,
        atkCd: 0.6 + rng(),
        atkAnim: 0,
        hurt: 0,
        dead: 0,
        alive: true,
        rig,
        spiritMesh,
      };
      this.enemies.push(e);
    };

    for (const isl of ISLANDS) {
      const vx = isl.x + isl.villageOffset.x;
      const vz = isl.z + isl.villageOffset.z;
      const isFree = this.liberated.has(isl.id);

      // Allied island defenders on Yara and liberated islands (plus 1-2 scouts on contested ones)
      const allyCount = isFree ? 3 : isl.faction === "contested" ? 1 : 0;
      for (let a = 0; a < allyCount; a++) {
        const ang = (a / Math.max(1, allyCount)) * TAU + 1.2;
        const ax = vx + Math.cos(ang) * 11;
        const az = vz + Math.sin(ang) * 11;
        const ay = Math.max(0.4, getTerrainHeight(ax, az));
        const rig = a % 2 === 0 ? createTidebornRig(this.assets, "villager", 1.04) : createArayaRig(this.assets, "islander", 1.04);
        rig.setWeapon(a % 2 === 0 ? "macana_club" : "azagaya_spear");
        rig.root.position.set(ax, ay, az);
        this.scene.add(rig.root);
        this.allies.push({
          id: `ally_${isl.id}_${a}`,
          islandId: isl.id,
          x: ax,
          y: ay,
          z: az,
          homeX: ax,
          homeZ: az,
          yaw: ang,
          hp: 140,
          maxHp: 140,
          atkCd: 0.5,
          atkAnim: 0,
          rig,
        });
      }

      if (isFree) continue;

      // Enemy garrisons
      const count = isl.biome === "fortress" ? 9 : isl.biome === "highland" ? 7 : 6;
      const types: EnemyArchetype[] = ["rodelero", "arquebusier", "halberdier", "rodelero"];
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * TAU + rng() * 0.4;
        const dist = 10 + rng() * 24;
        const ex = vx + Math.cos(ang) * dist;
        const ez = vz + Math.sin(ang) * dist;
        if (getTerrainHeight(ex, ez) < 0.6) continue;
        makeEnemy(`en_${isl.id}_${i}`, isl.id, types[i % types.length], ex, ez);
      }

      // Nocturnal Mabuya shades haunting outer ruins of Aroa & Maruva
      if (isl.biome === "rainforest" || isl.biome === "volcanic") {
        makeEnemy(`mab_${isl.id}_0`, isl.id, "mabuya", isl.x + isl.shrineOffset.x - 14, isl.z + isl.shrineOffset.z + 14);
      }

      // Island Boss
      if (isl.bossId && !this.defeatedBosses.has(isl.bossId)) {
        const bx = isl.biome === "fortress" ? vx - 4 : isl.x + isl.shrineOffset.x;
        const bz = isl.biome === "fortress" ? vz : isl.z + isl.shrineOffset.z + 12;
        makeEnemy(`boss_${isl.id}`, isl.id, isl.bossId, bx, bz);
      }
    }
  }

  private buildParticles() {
    const pos = new Float32Array(this.maxParticles * 3);
    const col = new Float32Array(this.maxParticles * 3);
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    geo.setAttribute("color", new T.BufferAttribute(col, 3));
    const mat = new T.PointsMaterial({
      map: this.assets.textures.glow,
      size: 0.9,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: T.AdditiveBlending,
      depthWrite: false,
    });
    this.particlePoints = new T.Points(geo, mat);
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);
  }

  private emitBurst(x: number, y: number, z: number, colorHex: number, count = 14, speed = 7, size = 0.8) {
    const c = new T.Color(colorHex);
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxParticles) this.particles.shift();
      const a = Math.random() * TAU;
      const e = (Math.random() - 0.25) * Math.PI;
      const sp = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({
        x,
        y,
        z,
        vx: Math.cos(a) * Math.cos(e) * sp,
        vy: Math.sin(e) * sp + 2.2,
        vz: Math.sin(a) * Math.cos(e) * sp,
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.75,
        size,
        r: c.r,
        g: c.g,
        b: c.b,
      });
    }
  }

  private emitRing(x: number, y: number, z: number, colorHex: number, maxScale = 9) {
    const mesh = new T.Mesh(
      new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({
        map: this.assets.textures.ring,
        color: colorHex,
        transparent: true,
        opacity: 0.9,
        blending: T.AdditiveBlending,
        depthWrite: false,
      })
    );
    mesh.position.set(x, y + 0.25, z);
    this.scene.add(mesh);
    this.rings.push({ mesh, life: 0.55, maxLife: 0.55, maxScale });
  }

  // --- QUALITY & 160 FPS PERFORMANCE PRESETS ---
  applyQuality(preset: GameSettings["quality"]) {
    this.settings.quality = preset;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    const cores = navigator.hardwareConcurrency || 4;
    const resolved =
      preset === "auto" ? (cores >= 8 ? "high" : cores >= 4 ? "high" : "performance") : preset;

    if (resolved === "ultra") {
      this.effectiveQuality = "Ultra (Bloom + 2K Shadows)";
      this.renderer.setPixelRatio(Math.min(dpr, 1.75));
      this.renderer.shadowMap.enabled = true;
      this.atmo.sunLight.shadow.mapSize.set(2048, 2048);
      if (!this.composer) {
        this.composer = new EffectComposer(this.renderer);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        this.bloomPass = new UnrealBloomPass(new T.Vector2(w, h), 0.34, 0.55, 0.86);
        this.composer.addPass(this.bloomPass);
        this.composer.addPass(new OutputPass());
      }
      this.composer.setSize(w, h);
    } else if (resolved === "high") {
      this.effectiveQuality = "High (160 FPS Ready)";
      this.renderer.setPixelRatio(Math.min(dpr, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.atmo.sunLight.shadow.mapSize.set(1024, 1024);
      this.composer = null;
    } else {
      this.effectiveQuality = "160 FPS Performance";
      this.renderer.setPixelRatio(Math.min(dpr, 1.0));
      this.renderer.shadowMap.enabled = false;
      this.composer = null;
    }
    this.renderer.setSize(w, h);
  }

  updateSettings(next: Partial<GameSettings>) {
    this.settings = { ...this.settings, ...next };
    if (next.quality) this.applyQuality(next.quality);
    if (next.fov && this.camera) {
      this.camera.fov = next.fov;
      this.camera.updateProjectionMatrix();
    }
    this.sound.setConfig(this.settings.sound, this.settings.volume);
    if (next.timeLock && next.timeLock !== "cycle") {
      const map = { dawn: 0.28, noon: 0.48, golden: 0.73, dusk: 0.82, night: 0.04 };
      this.timeOfDay = map[next.timeLock];
    }
    this.syncUiState();
  }

  setInputBlocked(blocked: boolean) {
    this.inputBlocked = blocked;
    if (blocked) {
      this.keys.clear();
      this.mouseDown = false;
      this.dragging = false;
      this.charge = 0;
      if (document.pointerLockElement === this.renderer?.domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    this.setInputBlocked(paused);
  }

  setTitleOrbit(active: boolean) {
    this.titleOrbit = active;
  }

  setTouchMove(x: number, y: number) {
    this.touchMove.x = x;
    this.touchMove.y = y;
  }

  // --- EVENTS ---
  private onResize = () => {
    if (!this.renderer || !this.camera) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.sound.unlock();
    const k = e.code;

    if (k === "Escape" || k === "KeyP") {
      e.preventDefault();
      this.cb.onToggleOverlay("pause");
      return;
    }
    if (k === "KeyM") {
      e.preventDefault();
      this.cb.onToggleOverlay("map");
      return;
    }
    if (k === "KeyI" || k === "Tab") {
      e.preventDefault();
      this.cb.onToggleOverlay("inventory");
      return;
    }
    if (k === "KeyJ") {
      e.preventDefault();
      this.cb.onToggleOverlay("quests");
      return;
    }
    if (k === "F3") {
      e.preventDefault();
      this.updateSettings({ showFps: !this.settings.showFps });
      return;
    }

    if (this.inputBlocked || this.paused || this.titleOrbit) return;

    this.keys.add(k);
    if (k === "KeyV") {
      this.firstPerson = !this.firstPerson;
      this.playerRig.figure.visible = !this.firstPerson;
    } else if (k === "KeyE") {
      this.triggerInteract();
    } else if (k === "KeyQ") {
      this.triggerSunburst();
    } else if (k === "KeyR") {
      this.triggerConch();
    } else if (k === "Space" && !this.aboard && this.grounded && !this.swimming) {
      this.pvy = 9.6;
      this.grounded = false;
    } else if (k.startsWith("Digit")) {
      const slot = Number(k.replace("Digit", ""));
      const w = WEAPONS.find((wp) => wp.slot === slot);
      if (w) this.equipWeapon(w.id);
    } else if (k === "KeyF") {
      this.mouseDown = true;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === "KeyF") {
      if (this.mouseDown) this.releaseAttack();
      this.mouseDown = false;
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.inputBlocked || this.paused || this.titleOrbit) return;
    this.sound.unlock();
    if (e.button === 0) {
      this.dragDist = 0;
      if (document.pointerLockElement === this.renderer.domElement) {
        this.mouseDown = true;
      } else {
        this.dragging = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.mouseDown = true;
      }
    } else if (e.button === 2) {
      this.dragging = true;
      this.dragDist = 0;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.inputBlocked || this.paused || this.titleOrbit) return;
    const sens = 0.0022 * (this.settings.sensitivity / 50);
    if (document.pointerLockElement === this.renderer.domElement) {
      this.camYaw -= e.movementX * sens;
      this.camPitch = clamp(this.camPitch + e.movementY * sens, -0.35, 1.05);
    } else if (this.dragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.dragDist += Math.abs(dx) + Math.abs(dy);
      if (this.dragDist > 6) this.charge = 0;
      this.camYaw -= dx * sens * 1.45;
      this.camPitch = clamp(this.camPitch + dy * sens * 1.35, -0.35, 1.05);
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0 && this.mouseDown) {
      if (document.pointerLockElement === this.renderer.domElement || this.dragDist < 10) {
        this.releaseAttack();
      } else {
        this.charge = 0;
      }
      this.mouseDown = false;
    }
    this.dragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.inputBlocked || this.paused || this.titleOrbit) return;
    const unlocked = WEAPONS.filter((w) => this.unlockedWeapons.has(w.id));
    const idx = unlocked.findIndex((w) => w.id === this.equippedWeapon);
    if (idx >= 0 && unlocked.length > 1) {
      const next = (idx + (e.deltaY > 0 ? 1 : -1) + unlocked.length) % unlocked.length;
      this.equipWeapon(unlocked[next].id);
    }
  };

  private onDblClick = () => {
    if (this.inputBlocked || this.paused || this.titleOrbit) return;
    this.renderer.domElement.requestPointerLock?.();
  };

  private onContextMenu = (e: MouseEvent) => e.preventDefault();

  private bindEvents() {
    window.addEventListener("resize", this.onResize);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    const el = this.renderer.domElement;
    el.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    el.addEventListener("wheel", this.onWheel, { passive: true });
    el.addEventListener("dblclick", this.onDblClick);
    el.addEventListener("contextmenu", this.onContextMenu);
  }

  // --- PUBLIC GAMEPLAY ACTIONS ---
  equipWeapon(id: WeaponId) {
    if (!this.unlockedWeapons.has(id)) {
      this.notify("Weapon Locked", `Forge or earn the ${WEAPON_MAP[id].name} first.`, "gold");
      return;
    }
    this.equippedWeapon = id;
    this.playerRig.setWeapon(id);
    this.charge = 0;
  }

  triggerAttack() {
    this.sound.unlock();
    this.performAttack(false);
  }

  private releaseAttack() {
    const isCharged = this.charge > 0.55;
    this.performAttack(isCharged);
    this.charge = 0;
  }

  private performAttack(charged: boolean) {
    if (this.weaponCd > 0 || this.inputBlocked || this.paused) return;
    const w = WEAPON_MAP[this.equippedWeapon];
    if (this.spirit < w.spiritCost) {
      if (w.kind === "magic") {
        // Still allow weak pulse without spirit
      }
    }
    this.weaponCd = w.cooldown;
    this.atkAnim = 1;
    this.atkKind = w.kind;
    this.spirit = Math.max(0, this.spirit - (charged ? w.spiritCost * 2.5 : w.spiritCost));
    this.stamina = Math.max(0, this.stamina - w.staminaCost);

    const aimYaw = this.camYaw;
    this.pYaw = aimYaw;
    const fx = Math.sin(aimYaw);
    const fz = Math.cos(aimYaw);
    const dmg = Math.round(w.damage * this.buffDamage * (1 + (this.level - 1) * 0.08) * (charged ? 1.85 : 1));

    if (w.id === "tidecall_staff") {
      this.sound.playTidecall(charged);
      if (charged) {
        // Araya's charged Tidal Surge wave!
        this.emitRing(this.px + fx * 3.5, this.py, this.pz + fz * 3.5, 0x2dd4bf, 14);
        this.emitBurst(this.px + fx * 3.5, this.py + 1.2, this.pz + fz * 3.5, 0x5eead4, 28, 12);
        this.shake = Math.max(this.shake, 0.35);
        this.damageEnemiesInRadius(this.px + fx * 4.5, this.pz + fz * 4.5, 10.5, dmg, 11);
      } else {
        this.spawnProjectile(this.px + fx * 0.9, this.py + 1.5, this.pz + fz * 0.9, fx, -Math.sin(this.camPitch - 0.12), fz, w.projectileSpeed!, dmg, w.splashRadius ?? 2.5, true, 0.5, 0x2dd4bf, 0.28);
      }
    } else if (w.id === "guayacan_bow" || w.id === "atlatl_sling" || (w.id === "azagaya_spear" && charged)) {
      this.sound.playBow();
      const col = w.id === "atlatl_sling" ? 0xfacc15 : w.id === "azagaya_spear" ? 0xfb923c : 0x86efac;
      this.spawnProjectile(
        this.px + fx * 0.9,
        this.py + 1.55,
        this.pz + fz * 0.9,
        fx,
        -Math.sin(this.camPitch - 0.16) + 0.08,
        fz,
        w.projectileSpeed ?? 56,
        dmg,
        w.splashRadius ?? 1.2,
        true,
        w.id === "atlatl_sling" ? 3.5 : 8.5,
        col,
        0.16
      );
    } else {
      // Melee cleave arc (Macana, Azagaya thrust, Toledo Sabre)
      this.sound.playMelee(w.id === "macana_club");
      const col = w.id === "toledo_sabre" ? 0xe2e8f0 : w.id === "macana_club" ? 0xf59e0b : 0xfb923c;
      this.emitBurst(this.px + fx * 2.2, this.py + 1.2, this.pz + fz * 2.2, col, 10, 6);
      this.damageEnemiesInRadius(this.px + fx * (w.range * 0.55), this.pz + fz * (w.range * 0.55), w.range * 0.85, dmg, w.id === "macana_club" ? 9 : 4.5);
    }
  }

  triggerSunburst() {
    if (this.sunburstCd > 0 || this.inputBlocked) return;
    this.sound.unlock();
    this.sound.playSunburst();
    this.sunburstCd = this.sunburstMaxCd;
    this.shieldTimer = 4.5;
    this.shake = Math.max(this.shake, 0.42);
    this.emitRing(this.px, this.py, this.pz, 0xfbbf24, 18);
    this.emitBurst(this.px, this.py + 1.3, this.pz, 0xfde047, 36, 14);
    this.damageEnemiesInRadius(this.px, this.pz, 12.5, Math.round(58 * (1 + (this.level - 1) * 0.1)), 14);
    this.notify("Sunburst of Yúcahu", "Solar shield active · Foes repelled", "gold");
  }

  triggerConch() {
    if (this.conchCd > 0 || this.inputBlocked) return;
    this.sound.unlock();
    this.sound.playConch();
    this.conchCd = this.conchMaxCd;
    this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.35));
    this.spirit = Math.min(this.maxSpirit, this.spirit + 45);
    this.stamina = this.maxStamina;
    this.emitRing(this.px, this.py, this.pz, 0x38bdf8, 22);
    this.emitBurst(this.px, this.py + 1.6, this.pz, 0x99f6e4, 24, 9);
    for (const a of this.allies) {
      if (Math.hypot(a.x - this.px, a.z - this.pz) < 38) a.hp = a.maxHp;
    }
    this.notify("Atabey's Conch Call", "Vitality & Spirit restored · Allies rallied", "aqua");
  }

  triggerInteract() {
    if (this.aboard) {
      // Disembark to nearest safe spot
      const b = this.aboard;
      this.aboard = null;
      this.px = b.x + Math.cos(b.yaw) * 4.2;
      this.pz = b.z - Math.sin(b.yaw) * 4.2;
      this.py = Math.max(0.2, getTerrainHeight(this.px, this.pz));
      this.sound.playStep(true);
      return;
    }
    this.currentPrompt?.action();
  }

  private spawnProjectile(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    speed: number,
    damage: number,
    splash: number,
    fromPlayer: boolean,
    gravity: number,
    color: number,
    radius: number
  ) {
    const len = Math.hypot(dx, dy, dz) || 1;
    const mesh = new T.Mesh(
      new T.SphereGeometry(radius, 8, 8),
      new T.MeshBasicMaterial({ color })
    );
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      x,
      y,
      z,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      vz: (dz / len) * speed,
      life: 2.2,
      damage,
      splash,
      fromPlayer,
      gravity,
      color,
    });
  }

  private damageEnemiesInRadius(cx: number, cz: number, r: number, dmg: number, knock: number) {
    let hitAny = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - cx, e.z - cz);
      if (d <= r) {
        this.damageEnemy(e, dmg, e.x - this.px, e.z - this.pz, knock);
        hitAny = true;
      }
    }
    if (hitAny) {
      this.hitMarker = 0.22;
      this.sound.playHit(dmg > 45);
    }
  }

  private damageEnemy(e: EnemyEntity, dmg: number, kx: number, kz: number, knock: number) {
    if (!e.alive) return;
    e.hp -= dmg;
    e.hurt = 1;
    const kl = Math.hypot(kx, kz) || 1;
    e.x += (kx / kl) * knock * 0.22;
    e.z += (kz / kl) * knock * 0.22;
    this.emitBurst(e.x, e.y + 1.3, e.z, e.archetype === "mabuya" ? 0xc084fc : 0xfb7185, 8, 5.5);

    if (e.hp <= 0) {
      e.alive = false;
      e.hp = 0;
      this.stats.enemiesDefeated++;
      const xpGain = e.boss ? 220 : e.archetype === "halberdier" ? 55 : 35;
      const goldGain = e.boss ? 120 : 12 + Math.floor(Math.random() * 14);
      this.grantXp(xpGain);
      this.gold += goldGain;
      this.emitBurst(e.x, e.y + 1.2, e.z, 0xfbbf24, e.boss ? 38 : 16, e.boss ? 11 : 6);

      // Loot drop
      if (e.boss) {
        this.stats.bossesDefeated++;
        this.defeatedBosses.add(e.archetype);
        this.addItem("toledo_steel", 2, "backpack");
        this.addItem("guanin_ingot", 1, "backpack");
        this.pearls += 4;
        this.showBanner("VILLAIN DEFEATED", e.name, "gold");
        this.sound.playFanfare();
        this.recordEvent("boss", `Defeated ${e.name}`, `${this.saveMeta.heroName} vanquished ${e.name} on ${ISLAND_MAP[e.islandId]?.name ?? "the isles"}.`, ISLAND_MAP[e.islandId]?.name ?? "Archipelago");
        this.advanceQuest("defeat_boss", e.archetype, 1);
        if (e.archetype === "boss_salazar") this.unlockCodex("codex_salazar");
        if (e.archetype === "boss_toribio") this.unlockCodex("codex_toribio");
      } else {
        if (Math.random() < 0.45) this.addItem(e.archetype === "mabuya" ? "mother_of_pearl" : "obsidian_shard", 1, "backpack");
        if (Math.random() < 0.35) this.addItem("casabe_bread", 1, "backpack");
      }

      this.advanceQuest("defeat_enemy", undefined, 1);
      this.checkIslandLiberation(e.islandId);
      this.syncUiState();
    }
  }

  private checkIslandLiberation(islandId: string) {
    if (this.liberated.has(islandId)) return;
    const remaining = this.enemies.filter((e) => e.islandId === islandId && e.alive).length;
    if (remaining === 0) {
      this.liberated.add(islandId);
      const isl = ISLAND_MAP[islandId];
      this.showBanner("ISLAND LIBERATED", `${isl.name} — ${isl.subtitle}`, "aqua");
      this.sound.playFanfare();
      this.grantXp(160);
      this.gold += 80;
      this.advanceQuest("liberate", islandId, 1);
      this.recordEvent("liberation", `${isl.name} Freed`, `The defenders reclaimed ${isl.name} and raised the sovereign pennant.`, isl.name);
      this.unlockCodex(`codex_${islandId}`);

      if (this.liberated.size >= ISLANDS.length && !this.campaignComplete) {
        this.campaignComplete = true;
        this.showBanner("SOVEREIGN VICTORY", "All Six Isles Are Free!", "gold");
        this.recordEvent("liberation", "The Sovereign Isles United", `${this.saveMeta.heroName} broke the entire armada and liberated all six islands.`, "Fortaleza del Sol");
      }
      this.triggerSave();
      this.syncUiState();
    }
  }

  private grantXp(amount: number) {
    this.xp += amount;
    while (this.xp >= xpForLevel(this.level)) {
      this.xp -= xpForLevel(this.level);
      this.level++;
      this.maxHp += 18;
      this.maxSpirit += 12;
      this.hp = this.maxHp;
      this.spirit = this.maxSpirit;
      this.notify(`Level ${this.level} Reached!`, "Vitality, Spirit & Attack Power increased", "gold");
      this.emitRing(this.px, this.py, this.pz, 0xfbbf24, 10);
    }
  }

  // --- INVENTORY, STORAGE, CRAFTING & TRADE ---
  addItem(itemId: string, qty: number, container: ContainerType = "backpack") {
    const def = ITEM_MAP[itemId];
    if (!def || qty <= 0) return;
    const existing = this.inventory.find((i) => i.itemId === itemId && i.container === container);
    if (existing) {
      existing.quantity = Math.min(def.maxStack * 5, existing.quantity + qty);
    } else {
      const slotIndex = this.inventory.filter((i) => i.container === container).length;
      this.inventory.push({ itemId, quantity: qty, container, slotIndex });
    }
    if (container === "backpack") {
      this.stats.itemsGathered += qty;
      this.advanceQuest("collect", itemId, qty);
    }
  }

  transferItem(itemId: string, from: ContainerType, to: ContainerType, qty: number) {
    if (from === to || qty <= 0) return;
    const src = this.inventory.find((i) => i.itemId === itemId && i.container === from);
    if (!src || src.quantity < qty) return;
    src.quantity -= qty;
    if (src.quantity <= 0) {
      this.inventory = this.inventory.filter((i) => i !== src);
    }
    const dst = this.inventory.find((i) => i.itemId === itemId && i.container === to);
    if (dst) dst.quantity += qty;
    else {
      this.inventory.push({
        itemId,
        quantity: qty,
        container: to,
        slotIndex: this.inventory.filter((i) => i.container === to).length,
      });
    }
    this.sound.playChime();
    this.syncUiState();
    this.triggerSave();
  }

  useItem(itemId: string) {
    const entry = this.inventory.find((i) => i.itemId === itemId && i.container === "backpack");
    const def = ITEM_MAP[itemId];
    if (!entry || !def || !def.effect) return;
    const eff = def.effect;
    if (eff.healHp) this.hp = Math.min(this.maxHp, this.hp + eff.healHp);
    if (eff.restoreSpirit) this.spirit = Math.min(this.maxSpirit, this.spirit + eff.restoreSpirit);
    if (eff.restoreStamina) this.stamina = Math.min(this.maxStamina, this.stamina + eff.restoreStamina);
    if (eff.buffDamage && eff.buffDuration) {
      this.buffDamage = eff.buffDamage;
      this.buffTimer = eff.buffDuration;
    }
    if (eff.unlockWeapon) {
      this.unlockedWeapons.add(eff.unlockWeapon);
      this.equipWeapon(eff.unlockWeapon);
      this.notify("Weapon Unlocked", WEAPON_MAP[eff.unlockWeapon].name, "gold");
    } else {
      this.notify(`Used ${def.name}`, def.description, "emerald");
    }
    entry.quantity--;
    if (entry.quantity <= 0) this.inventory = this.inventory.filter((i) => i !== entry);
    this.sound.playChime();
    this.syncUiState();
  }

  craftRecipe(recipeId: string): boolean {
    const r = RECIPES.find((rc) => rc.id === recipeId);
    if (!r) return false;
    for (const ing of r.ingredients) {
      const total = this.inventory
        .filter((i) => i.itemId === ing.itemId && (i.container === "backpack" || i.container === "vault"))
        .reduce((s, i) => s + i.quantity, 0);
      if (total < ing.qty) {
        this.notify("Missing Materials", `Need ${ing.qty}× ${ITEM_MAP[ing.itemId]?.name ?? ing.itemId}`, "crimson");
        return false;
      }
    }
    for (const ing of r.ingredients) {
      let rem = ing.qty;
      for (const cont of ["backpack", "vault"] as ContainerType[]) {
        const row = this.inventory.find((i) => i.itemId === ing.itemId && i.container === cont);
        if (!row) continue;
        const take = Math.min(rem, row.quantity);
        row.quantity -= take;
        rem -= take;
        if (row.quantity <= 0) this.inventory = this.inventory.filter((i) => i !== row);
        if (rem <= 0) break;
      }
    }
    this.addItem(r.outputId, r.outputQty, "backpack");
    const outDef = ITEM_MAP[r.outputId];
    if (outDef?.effect?.unlockWeapon) {
      this.unlockedWeapons.add(outDef.effect.unlockWeapon);
      this.equipWeapon(outDef.effect.unlockWeapon);
    }
    this.sound.playFanfare();
    this.notify("Crafted!", `${r.outputQty}× ${outDef?.name ?? r.name}`, "gold");
    this.syncUiState();
    this.triggerSave();
    return true;
  }

  buyItem(itemId: string) {
    const def = ITEM_MAP[itemId];
    if (!def) return;
    if (this.gold < def.valueGold) {
      this.notify("Not Enough Guanín", `Requires ${def.valueGold} gold`, "crimson");
      return;
    }
    this.gold -= def.valueGold;
    this.addItem(itemId, 1, "backpack");
    if (def.effect?.unlockWeapon) {
      this.unlockedWeapons.add(def.effect.unlockWeapon);
      this.equipWeapon(def.effect.unlockWeapon);
    }
    this.sound.playChime();
    this.notify("Purchased", def.name, "gold");
    this.syncUiState();
  }

  sellItem(itemId: string) {
    const entry = this.inventory.find((i) => i.itemId === itemId && i.container === "backpack");
    const def = ITEM_MAP[itemId];
    if (!entry || !def || def.category === "quest") return;
    const price = Math.max(2, Math.round(def.valueGold * 0.65));
    entry.quantity--;
    if (entry.quantity <= 0) this.inventory = this.inventory.filter((i) => i !== entry);
    this.gold += price;
    this.sound.playChime();
    this.notify("Bartered", `+${price} Guanín for ${def.name}`, "gold");
    this.syncUiState();
  }

  healPlayerFull(blessing = false) {
    this.hp = this.maxHp;
    this.spirit = this.maxSpirit;
    this.stamina = this.maxStamina;
    if (blessing) {
      this.buffDamage = 1.3;
      this.buffTimer = 45;
      this.emitRing(this.px, this.py, this.pz, 0x2dd4bf, 8);
      this.notify("Ancestral Blessing", "Fully restored · +30% Attack for 45s", "aqua");
    } else {
      this.notify("Restored", "Vitality and Spirit renewed", "emerald");
    }
    this.sound.playChime();
  }

  // --- QUESTS, WAYPOINTS & FAST TRAVEL ---
  acceptQuest(questId: string) {
    const q = this.quests.find((qs) => qs.questId === questId);
    const def = QUEST_MAP[questId];
    if (!q || !def || q.status !== "available") return;
    q.status = "active";
    this.trackQuest(questId);
    this.sound.playChime();
    this.notify("Quest Accepted", def.title, "gold");
    this.syncUiState();
  }

  trackQuest(questId: string) {
    for (const q of this.quests) q.tracked = q.questId === questId;
    const def = QUEST_MAP[questId];
    if (def) this.waypoint = { x: def.waypoint.x, z: def.waypoint.z, label: def.title };
    this.syncUiState();
  }

  onTalkedToNpc(npcId: string) {
    this.advanceQuest("talk", npcId, 1);
  }

  private advanceQuest(kind: string, ref: string | undefined, amount: number) {
    let changed = false;
    for (const qs of this.quests) {
      if (qs.status !== "active") continue;
      const def = QUEST_MAP[qs.questId];
      if (!def) continue;
      for (const obj of def.objectives) {
        if (obj.kind !== kind) continue;
        if (obj.ref && obj.ref !== ref) continue;
        const cur = qs.progress[obj.id] ?? 0;
        if (cur < obj.target) {
          qs.progress[obj.id] = Math.min(obj.target, cur + amount);
          changed = true;
        }
      }
      const allDone = def.objectives.every((o) => (qs.progress[o.id] ?? 0) >= o.target);
      if (allDone) {
        qs.status = "completed";
        qs.tracked = false;
        this.stats.questsCompleted++;
        this.grantXp(def.rewards.xp);
        this.gold += def.rewards.gold;
        if (def.rewards.pearls) this.pearls += def.rewards.pearls;
        if (def.rewards.items) {
          for (const it of def.rewards.items) this.addItem(it.itemId, it.qty, "backpack");
        }
        if (def.rewards.unlockWeapon) {
          this.unlockedWeapons.add(def.rewards.unlockWeapon);
          this.notify("New Weapon Earned!", WEAPON_MAP[def.rewards.unlockWeapon].name, "gold");
        }
        this.showBanner("QUEST COMPLETE", def.title, "gold");
        this.sound.playFanfare();
        this.recordEvent("quest", `Completed: ${def.title}`, def.summary, def.island);
        // Auto-track next active quest
        const next = this.quests.find((q) => q.status === "active");
        if (next) this.trackQuest(next.questId);
        this.triggerSave();
      }
    }
    if (changed) this.syncUiState();
  }

  setWaypoint(x: number, z: number, label: string) {
    this.waypoint = { x, z, label };
    this.notify("Waypoint Set", label, "aqua");
  }

  fastTravel(islandId: string) {
    const isl = ISLAND_MAP[islandId];
    if (!isl) return;
    if (!this.liberated.has(islandId)) {
      this.notify("Harbor Occupied", `Liberate ${isl.name} first to fast travel.`, "crimson");
      return;
    }
    this.aboard = null;
    this.px = isl.x + isl.villageOffset.x + 4;
    this.pz = isl.z + isl.villageOffset.z + 6;
    this.py = getTerrainHeight(this.px, this.pz) + 0.5;
    this.camPos.set(this.px - 8, this.py + 5, this.pz - 8);
    this.showBanner(isl.name.toUpperCase(), isl.subtitle, "aqua");
    this.sound.playChime();
  }

  private unlockCodex(id: string) {
    if (this.discoveredCodex.has(id)) return;
    const entry = CODEX_ENTRIES.find((c) => c.id === id);
    if (!entry) return;
    this.discoveredCodex.add(id);
    this.notify("Codex Discovered", entry.title, "violet");
  }

  private recordEvent(category: string, title: string, detail: string, island: string) {
    this.pendingEvents.push({ category, title, detail, island });
  }

  private showBanner(title: string, subtitle: string, tone: "gold" | "aqua" | "crimson") {
    this.banner = { title, subtitle, tone, timer: 3.8 };
  }

  private notify(title: string, detail: string | undefined, tone: HudNotification["tone"]) {
    this.cb.onNotify({ id: this.notifSeq++, title, detail, tone });
  }

  private syncUiState() {
    this.cb.onStateSync({
      inventory: this.inventory.map((i) => ({ ...i })),
      quests: this.quests.map((q) => ({ ...q, progress: { ...q.progress } })),
      gold: this.gold,
      pearls: this.pearls,
      unlockedWeapons: Array.from(this.unlockedWeapons),
      discoveredCodex: Array.from(this.discoveredCodex),
      liberatedIslands: Array.from(this.liberated),
      awakenedShrines: Array.from(this.awakened),
      defeatedBosses: Array.from(this.defeatedBosses),
      blessedSpirits: Array.from(this.blessedSpirits),
      stats: { ...this.stats },
      settings: { ...this.settings },
    });
  }

  buildSaveSnapshot(): SaveSnapshot {
    return {
      id: this.saveMeta.id,
      slotName: this.saveMeta.slotName,
      heroName: this.saveMeta.heroName,
      heroOutfit: this.saveMeta.heroOutfit,
      currentIsland: this.currentIsland,
      posX: this.px,
      posY: this.py,
      posZ: this.pz,
      yaw: this.pYaw,
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      spirit: Math.round(this.spirit),
      maxSpirit: this.maxSpirit,
      stamina: Math.round(this.stamina),
      level: this.level,
      xp: this.xp,
      guaninGold: this.gold,
      pearls: this.pearls,
      equippedWeapon: this.equippedWeapon,
      timeOfDay: this.timeOfDay,
      playtimeSeconds: Math.round(this.playtime),
      campaignComplete: this.campaignComplete,
      worldState: {
        liberatedIslands: Array.from(this.liberated),
        awakenedShrines: Array.from(this.awakened),
        defeatedBosses: Array.from(this.defeatedBosses),
        lootedChests: Array.from(this.lootedChests),
        unlockedWeapons: Array.from(this.unlockedWeapons),
        discoveredCodex: Array.from(this.discoveredCodex),
        blessedSpirits: Array.from(this.blessedSpirits),
        waypoint: this.waypoint,
        boats: this.boats.map((b) => ({
          id: b.id,
          kind: b.kind,
          x: b.x,
          z: b.z,
          yaw: b.yaw,
          captured: b.captured,
        })),
        stats: { ...this.stats, distanceTraveled: Math.round(this.stats.distanceTraveled) },
        settings: { ...this.settings },
      },
      inventory: this.inventory.map((i) => ({ ...i })),
      quests: this.quests.map((q) => ({ ...q, progress: { ...q.progress } })),
    };
  }

  async triggerSave() {
    if (this.saving || !this.saveMeta?.id) return;
    this.saving = true;
    const events = this.pendingEvents.splice(0, this.pendingEvents.length);
    try {
      await this.cb.onSaveRequest(this.buildSaveSnapshot(), events);
      this.lastSavedAt = Date.now();
    } catch {
      this.pendingEvents.unshift(...events);
    } finally {
      this.saving = false;
    }
  }

  // --- MAIN LOOP ---
  private loop = (now: number) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    // FPS telemetry
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.frameMs = Number(((this.fpsAccum / this.fpsFrames) * 1000).toFixed(1));
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (!this.paused) {
      if (this.settings.timeLock === "cycle") {
        this.timeOfDay = (this.timeOfDay + dt * 0.0028) % 1;
      }
      if (!this.titleOrbit) {
        this.playtime += dt;
        this.updatePlayer(dt);
        this.updateBoats(dt);
        this.updateEnemies(dt);
        this.updateAllies(dt);
        this.updateProjectiles(dt);
        this.updateInteractions();
      }
      this.updateAmbientWorld(dt);
      this.updateParticles(dt);
      this.updateCamera(dt);
      this.sound.tick(dt, this.elapsed, this.py < 2.2 || Boolean(this.aboard));
    }

    this.atmo.update(this.elapsed, this.timeOfDay, this.px, this.pz);

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.066) {
      this.hudTimer = 0;
      this.emitHud();
    }

    this.saveTimer += dt;
    if (this.saveTimer >= 35 && !this.titleOrbit && !this.paused) {
      this.saveTimer = 0;
      this.triggerSave();
    }
  };

  private updatePlayer(dt: number) {
    this.weaponCd = Math.max(0, this.weaponCd - dt);
    this.atkAnim = Math.max(0, this.atkAnim - dt * 3.1);
    this.sunburstCd = Math.max(0, this.sunburstCd - dt);
    this.conchCd = Math.max(0, this.conchCd - dt);
    this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
    this.hitMarker = Math.max(0, this.hitMarker - dt * 2.5);
    this.hurtAnim = Math.max(0, this.hurtAnim - dt * 3.5);
    this.shake = Math.max(0, this.shake - dt * 1.8);
    if (this.buffTimer > 0) {
      this.buffTimer -= dt;
      if (this.buffTimer <= 0) this.buffDamage = 1;
    }
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    // Passive spirit & stamina regen
    this.spirit = Math.min(this.maxSpirit, this.spirit + dt * 7.5);
    this.stamina = Math.min(this.maxStamina, this.stamina + dt * 18);

    // Arrow key camera look
    if (this.keys.has("ArrowLeft")) this.camYaw += dt * 1.9;
    if (this.keys.has("ArrowRight")) this.camYaw -= dt * 1.9;
    if (this.keys.has("ArrowUp")) this.camPitch = clamp(this.camPitch - dt * 1.2, -0.35, 1.05);
    if (this.keys.has("ArrowDown")) this.camPitch = clamp(this.camPitch + dt * 1.2, -0.35, 1.05);

    // Hold-to-charge for Tidecall / Spear
    if (this.mouseDown && !this.inputBlocked && (this.equippedWeapon === "tidecall_staff" || this.equippedWeapon === "azagaya_spear")) {
      this.charge = clamp(this.charge + dt * 1.15, 0, 1);
    }

    const fwd = (this.keys.has("KeyW") ? 1 : 0) - (this.keys.has("KeyS") ? 1 : 0) - this.touchMove.y;
    const strafe = (this.keys.has("KeyD") ? 1 : 0) - (this.keys.has("KeyA") ? 1 : 0) + this.touchMove.x;
    const sprinting = (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) && this.stamina > 4;

    if (this.aboard) {
      const b = this.aboard;
      const targetSpd = fwd * b.maxSpeed * (sprinting ? 1.38 : 1) * (fwd < 0 ? 0.45 : 1);
      b.speed = lerp(b.speed, targetSpd, clamp(dt * 1.8, 0, 1));
      b.yaw -= strafe * b.turnRate * dt * (0.45 + Math.min(1, Math.abs(b.speed) / 10));
      const nx = clamp(b.x + Math.sin(b.yaw) * b.speed * dt, -WORLD_HALF + 60, WORLD_HALF - 60);
      const nz = clamp(b.z + Math.cos(b.yaw) * b.speed * dt, -WORLD_HALF + 60, WORLD_HALF - 60);
      if (getTerrainHeight(nx, nz) < (b.kind === "canoe" ? 0.25 : -1.1)) {
        this.stats.distanceTraveled += Math.hypot(nx - b.x, nz - b.z);
        b.x = nx;
        b.z = nz;
      } else {
        b.speed *= -0.25;
      }
      this.px = b.x;
      this.pz = b.z;
      this.py = b.seatY + Math.sin(this.elapsed * 1.8) * 0.12;
      this.pYaw = b.yaw;
      this.playerRig.root.position.set(this.px, this.py, this.pz);
      this.playerRig.root.rotation.y = this.pYaw;
      this.playerRig.update(dt, this.elapsed, 0, { boat: true, shield: this.shieldTimer > 0 });
      return;
    }

    const inputLen = Math.hypot(fwd, strafe);
    const moveSpeed = (this.swimming ? 6.2 : 8.4) * (sprinting && inputLen > 0.1 ? 1.62 : 1);
    if (sprinting && inputLen > 0.1) this.stamina = Math.max(0, this.stamina - dt * 20);

    let tx = 0;
    let tz = 0;
    if (inputLen > 0.05 && !this.inputBlocked) {
      const nf = fwd / Math.max(1, inputLen);
      const ns = strafe / Math.max(1, inputLen);
      const sinY = Math.sin(this.camYaw);
      const cosY = Math.cos(this.camYaw);
      tx = (sinY * nf - cosY * ns) * moveSpeed;
      tz = (cosY * nf + sinY * ns) * moveSpeed;
      const desiredYaw = Math.atan2(tx, tz);
      this.pYaw += angleDelta(this.pYaw, desiredYaw) * clamp(dt * 14, 0, 1);
    }

    this.pvx = lerp(this.pvx, tx, clamp(dt * 12, 0, 1));
    this.pvz = lerp(this.pvz, tz, clamp(dt * 12, 0, 1));

    const prevX = this.px;
    const prevZ = this.pz;
    this.px = clamp(this.px + this.pvx * dt, -WORLD_HALF + 40, WORLD_HALF - 40);
    this.pz = clamp(this.pz + this.pvz * dt, -WORLD_HALF + 40, WORLD_HALF - 40);

    // Resolve cylinder colliders
    for (const c of this.world.colliders) {
      const dx = this.px - c.x;
      const dz = this.pz - c.z;
      const minR = c.r + 0.55;
      const dSq = dx * dx + dz * dz;
      if (dSq < minR * minR && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        this.px = c.x + (dx / d) * minR;
        this.pz = c.z + (dz / d) * minR;
      }
    }

    this.stats.distanceTraveled += Math.hypot(this.px - prevX, this.pz - prevZ);

    const groundY = getTerrainHeight(this.px, this.pz);
    this.swimming = groundY < -0.65 && this.py <= 0.1;
    if (this.swimming) {
      this.py = lerp(this.py, -0.25 + Math.sin(this.elapsed * 2.4) * 0.08, clamp(dt * 8, 0, 1));
      this.pvy = 0;
      this.grounded = false;
    } else {
      this.pvy -= 24 * dt;
      this.py += this.pvy * dt;
      const floor = Math.max(groundY, -0.25);
      if (this.py <= floor) {
        this.py = floor;
        this.pvy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }
    }

    const horizSpd = Math.hypot(this.pvx, this.pvz);
    if (horizSpd > 2.2 && (this.grounded || this.swimming)) {
      this.stepTimer -= dt * (sprinting ? 1.5 : 1);
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.36;
        this.sound.playStep(this.swimming || groundY < 0.25);
      }
    }

    // Island arrival banner & codex discovery
    const near = getNearestIsland(this.px, this.pz);
    const label = near.island ? near.island.name : "Open Sea";
    if (near.island && near.island.id !== this.lastIslandId) {
      this.lastIslandId = near.island.id;
      this.showBanner(near.island.name.toUpperCase(), near.island.subtitle, near.island.faction === "occupied" ? "crimson" : "aqua");
      this.unlockCodex(`codex_${near.island.id}`);
    }
    this.currentIsland = label;

    // Shield visual
    const sm = this.shieldMesh.material as T.MeshBasicMaterial;
    sm.opacity = this.shieldTimer > 0 ? 0.24 + Math.sin(this.elapsed * 8) * 0.08 : 0;
    this.shieldMesh.rotation.y = this.elapsed * 1.4;

    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pYaw;
    this.playerRig.update(dt, this.elapsed, horizSpd, {
      swim: this.swimming,
      jump: this.grounded ? 0 : clamp((this.py - groundY) * 0.35, 0, 1),
      attack: this.atkAnim,
      attackKind: this.atkKind,
      hurt: this.hurtAnim,
      shield: this.shieldTimer > 0,
      floorY: groundY,
      charge: this.charge,
    });
  }

  private updateBoats(dt: number) {
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      if (b !== this.aboard) {
        b.speed = lerp(b.speed, 0, clamp(dt * 1.6, 0, 1));
      }
      const bob = Math.sin(this.elapsed * 1.35 + i * 1.7) * 0.16;
      b.mesh.position.set(b.x, bob + 0.05, b.z);
      b.mesh.rotation.set(
        Math.sin(this.elapsed * 1.1 + i) * 0.035,
        b.yaw,
        Math.cos(this.elapsed * 0.9 + i) * 0.045
      );
      if (i < 8) {
        this.atmo.keels[i].set(b.x, b.z, b.yaw, Math.abs(b.speed));
        this.atmo.keelScales[i] = b.keelScale;
      }
    }
  }

  private updateEnemies(dt: number) {
    for (const e of this.enemies) {
      if (!e.alive) {
        if (e.dead < 1) {
          e.dead = Math.min(1, e.dead + dt * 1.4);
          e.rig?.update(dt, this.elapsed, 0, { dead: e.dead });
          if (e.spiritMesh) e.spiritMesh.scale.setScalar(1 - e.dead);
          if (e.dead >= 1) {
            if (e.rig) e.rig.root.visible = false;
            if (e.spiritMesh) e.spiritMesh.visible = false;
          }
        }
        continue;
      }

      const distP = Math.hypot(this.px - e.x, this.pz - e.z);
      // Distance-gate AI for blazing 160 FPS
      if (distP > 190) continue;

      e.atkCd = Math.max(0, e.atkCd - dt);
      e.atkAnim = Math.max(0, e.atkAnim - dt * 2.8);
      e.hurt = Math.max(0, e.hurt - dt * 3.6);

      const aggroR = e.boss ? 42 : 28;
      let moveSpd = 0;

      if (distP < aggroR && !this.aboard) {
        const toYaw = Math.atan2(this.px - e.x, this.pz - e.z);
        e.yaw += angleDelta(e.yaw, toYaw) * clamp(dt * 7, 0, 1);
        if (distP > e.range * 0.85) {
          moveSpd = e.speed;
          const nx = e.x + Math.sin(e.yaw) * moveSpd * dt;
          const nz = e.z + Math.cos(e.yaw) * moveSpd * dt;
          if (getTerrainHeight(nx, nz) > -0.1) {
            e.x = nx;
            e.z = nz;
          }
        } else if (e.atkCd <= 0) {
          e.atkCd = e.boss ? 1.05 : e.range > 8 ? 2.1 : 1.35;
          e.atkAnim = 1;
          if (e.range > 8) {
            // Ranged shot (arquebus / inquisitor bolt)
            if (e.archetype === "arquebusier") this.sound.playGunshot();
            const col = e.archetype === "boss_toribio" ? 0xc084fc : 0xfb923c;
            this.spawnProjectile(
              e.x,
              e.y + 1.5,
              e.z,
              this.px - e.x,
              this.py - e.y,
              this.pz - e.z,
              e.archetype === "boss_toribio" ? 28 : 38,
              e.damage,
              1.1,
              false,
              0,
              col,
              0.2
            );
            this.emitBurst(e.x + Math.sin(e.yaw) * 0.9, e.y + 1.5, e.z + Math.cos(e.yaw) * 0.9, 0xfef3c7, 6, 4);
          } else {
            this.damagePlayer(e.damage);
          }
        }
      } else {
        // Gentle patrol near home
        const hd = Math.hypot(e.homeX - e.x, e.homeZ - e.z);
        if (hd > 3.5) {
          const hy = Math.atan2(e.homeX - e.x, e.homeZ - e.z);
          e.yaw += angleDelta(e.yaw, hy) * clamp(dt * 4, 0, 1);
          moveSpd = e.speed * 0.45;
          e.x += Math.sin(e.yaw) * moveSpd * dt;
          e.z += Math.cos(e.yaw) * moveSpd * dt;
        }
      }

      e.y = Math.max(0, getTerrainHeight(e.x, e.z));
      if (e.rig) {
        e.rig.root.position.set(e.x, e.y, e.z);
        e.rig.root.rotation.y = e.yaw;
        e.rig.update(dt, this.elapsed, moveSpd, {
          attack: e.atkAnim,
          attackKind: e.range > 8 ? "ranged" : "melee",
          hurt: e.hurt,
          floorY: e.y,
        });
      } else if (e.spiritMesh) {
        e.spiritMesh.position.set(e.x, e.y + Math.sin(this.elapsed * 3.2) * 0.28, e.z);
        e.spiritMesh.rotation.y = e.yaw;
      }
    }
  }

  private updateAllies(dt: number) {
    for (const a of this.allies) {
      if (Math.hypot(a.x - this.px, a.z - this.pz) > 150) continue;
      a.atkCd = Math.max(0, a.atkCd - dt);
      a.atkAnim = Math.max(0, a.atkAnim - dt * 2.6);
      let target: EnemyEntity | null = null;
      let best = 24;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(e.x - a.x, e.z - a.z);
        if (d < best) {
          best = d;
          target = e;
        }
      }
      let spd = 0;
      if (target) {
        a.yaw = Math.atan2(target.x - a.x, target.z - a.z);
        if (best > 2.6) {
          spd = 4.6;
          a.x += Math.sin(a.yaw) * spd * dt;
          a.z += Math.cos(a.yaw) * spd * dt;
        } else if (a.atkCd <= 0) {
          a.atkCd = 1.25;
          a.atkAnim = 1;
          this.damageEnemy(target, 14, target.x - a.x, target.z - a.z, 3);
        }
      }
      a.y = Math.max(0.2, getTerrainHeight(a.x, a.z));
      a.rig.root.position.set(a.x, a.y, a.z);
      a.rig.root.rotation.y = a.yaw;
      a.rig.update(dt, this.elapsed, spd, { attack: a.atkAnim, attackKind: "melee", floorY: a.y });
    }
  }

  private damagePlayer(amount: number) {
    if (this.shieldTimer > 0) {
      this.emitBurst(this.px, this.py + 1.2, this.pz, 0xfde047, 8, 5);
      return;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.damageFlash = 0.75;
    this.hurtAnim = 1;
    this.shake = Math.max(this.shake, 0.25);
    this.sound.playHurt();
    if (this.hp <= 0) {
      // Respawn safely at Yara hearth (preserving progress)
      const yara = ISLAND_MAP.yara;
      this.px = yara.x + yara.villageOffset.x + 2;
      this.pz = yara.z + yara.villageOffset.z + 4;
      this.py = getTerrainHeight(this.px, this.pz) + 0.5;
      this.hp = this.maxHp;
      this.spirit = this.maxSpirit;
      this.aboard = null;
      this.showBanner("SPIRIT RENEWED", "Atabey returned you to Yara's hearth", "aqua");
    }
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);

      let hit = p.life <= 0 || p.y < getTerrainHeight(p.x, p.z) - 0.1 || p.y < -1.5;
      if (!hit && p.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (Math.hypot(e.x - p.x, e.z - p.z) < (e.boss ? 2.1 : 1.35) && Math.abs(e.y + 1.2 - p.y) < 2.2) {
            hit = true;
            this.damageEnemiesInRadius(p.x, p.z, Math.max(1.6, p.splash), p.damage, 6);
            break;
          }
        }
      } else if (!hit && !p.fromPlayer) {
        if (Math.hypot(this.px - p.x, this.pz - p.z) < 1.15 && Math.abs(this.py + 1.1 - p.y) < 1.8) {
          hit = true;
          this.damagePlayer(p.damage);
        }
      }

      if (hit) {
        this.emitBurst(p.x, p.y, p.z, p.color, 9, 5.5);
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as T.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateInteractions() {
    this.currentPrompt = null;
    if (this.aboard) {
      this.currentPrompt = {
        prompt: { key: "E", label: `Disembark ${this.aboard.kind}`, sublabel: "W/S Sail · A/D Steer · Shift Full Sail", kind: "boat" },
        action: () => this.triggerInteract(),
      };
      return;
    }

    let bestD = Infinity;
    const consider = (d: number, prompt: HudPrompt, action: () => void) => {
      if (d < bestD) {
        bestD = d;
        this.currentPrompt = { prompt, action };
      }
    };

    for (const n of this.npcs) {
      const d = Math.hypot(n.def.x - this.px, n.def.z - this.pz);
      if (d < 4.5) {
        consider(d, { key: "E", label: `Speak with ${n.def.name}`, sublabel: n.def.role, kind: "npc" }, () => {
          this.onTalkedToNpc(n.def.id);
          this.cb.onOpenNpc(n.def);
        });
      }
    }

    for (const s of this.world.shrines) {
      const d = Math.hypot(s.x - this.px, s.z - this.pz);
      if (d < 6.0 && !s.awakened) {
        consider(d, { key: "E", label: `Awaken ${s.name}`, sublabel: "+25 Max Vitality · +20 Max Spirit", kind: "shrine" }, () => {
          s.awakened = true;
          this.awakened.add(s.islandId);
          this.stats.shrinesAwakened++;
          this.maxHp += 25;
          this.maxSpirit += 20;
          this.hp = this.maxHp;
          this.spirit = this.maxSpirit;
          const beam = s.beacon.getObjectByName("shrine_beam") as T.Mesh | undefined;
          if (beam) (beam.material as T.MeshBasicMaterial).color.setHex(0xfbbf24);
          const crys = s.beacon.getObjectByName("shrine_crystal") as T.Mesh | undefined;
          if (crys) {
            const cm = crys.material as T.MeshStandardMaterial;
            cm.color.setHex(0xfbbf24);
            cm.emissive.setHex(0xf59e0b);
          }
          this.emitRing(s.x, s.y, s.z, 0xfbbf24, 16);
          this.emitBurst(s.x, s.y + 2.4, s.z, 0xfde047, 34, 11);
          this.sound.playFanfare();
          this.showBanner("SHRINE AWAKENED", s.name, "gold");
          this.recordEvent("shrine", `Awakened ${s.name}`, `Permanent vitality and spirit flowed from the ancient sun court.`, ISLAND_MAP[s.islandId]?.name ?? "Archipelago");
          this.advanceQuest("awaken_shrine", s.islandId, 1);
          this.triggerSave();
          this.syncUiState();
        });
      }
    }

    for (const sp of this.spirits) {
      const d = Math.hypot(sp.x - this.px, sp.z - this.pz);
      if (d < 5.5 && !sp.blessed) {
        consider(d, { key: "E", label: `Commune with ${sp.name}`, sublabel: "Receive mythic spirit blessing", kind: "spirit" }, () => {
          sp.blessed = true;
          this.blessedSpirits.add(sp.id);
          this.addItem(sp.rewardItem, 1, "backpack");
          this.maxSpirit += 15;
          this.spirit = this.maxSpirit;
          this.hp = this.maxHp;
          this.unlockCodex(sp.codexId);
          this.emitRing(sp.x, sp.y, sp.z, 0xa78bfa, 14);
          this.emitBurst(sp.x, sp.y + 1.6, sp.z, 0x6ee7b7, 30, 10);
          this.sound.playFanfare();
          this.showBanner("SPIRIT BLESSING", `${sp.name} honors your path`, "aqua");
          this.recordEvent("spirit", `Blessed by ${sp.name}`, `${sp.name} bestowed a sacred relic and deepened ${this.saveMeta.heroName}'s spirit.`, ISLAND_MAP[sp.islandId]?.name ?? "Archipelago");
          this.advanceQuest("bless_spirit", sp.id, 1);
          this.triggerSave();
          this.syncUiState();
        });
      }
    }

    for (const c of this.world.chests) {
      if (c.looted) continue;
      const d = Math.hypot(c.x - this.px, c.z - this.pz);
      if (d < 3.6) {
        consider(d, { key: "E", label: "Open Supply Chest", sublabel: "Claim relics & provisions", kind: "chest" }, () => {
          c.looted = true;
          this.lootedChests.add(c.id);
          const lid = c.mesh.getObjectByName("chest_lid");
          if (lid) lid.rotation.x = -1.1;
          const glow = c.mesh.getObjectByName("chest_glow");
          if (glow) glow.visible = false;
          this.gold += c.gold;
          this.pearls += c.pearls;
          for (const it of c.loot) this.addItem(it.itemId, it.qty, "backpack");
          this.emitBurst(c.x, c.y + 0.9, c.z, 0xfde047, 22, 7);
          this.sound.playChime();
          this.notify("Chest Opened!", `+${c.gold} Guanín · +${c.pearls} Pearls · ${c.loot.length} items`, "gold");
          this.syncUiState();
          this.triggerSave();
        });
      }
    }

    for (const v of this.world.vaults) {
      const d = Math.hypot(v.x - this.px, v.z - this.pz);
      if (d < 4.2) {
        consider(d, { key: "E", label: "Open Village Storage Vault", sublabel: "Transfer items between Backpack, Vault & Ship Hold", kind: "storage" }, () => {
          this.cb.onOpenStorage("vault");
        });
      }
    }

    for (const st of this.world.stalls) {
      const d = Math.hypot(st.x - this.px, st.z - this.pz);
      if (d < 4.0) {
        consider(d, { key: "E", label: "Rest at Harvest Stall", sublabel: "Eat fresh fruit to restore Vitality", kind: "stall" }, () => {
          this.healPlayerFull(false);
        });
      }
    }

    for (const b of this.boats) {
      const reach = b.kind === "galleon" || b.kind === "caravel" ? 11.5 : 6.2;
      const d = Math.hypot(b.x - this.px, b.z - this.pz);
      if (d < reach) {
        consider(
          d,
          {
            key: "E",
            label: b.captured ? `Board ${b.kind}` : `Seize Enemy ${b.kind}!`,
            sublabel: "Take the helm & sail the archipelago",
            kind: "boat",
          },
          () => {
            if (!b.captured) {
              b.captured = true;
              this.stats.shipsCaptured++;
              this.gold += 60;
              this.sound.playFanfare();
              this.notify("Vessel Captured!", `The ${b.kind} now sails for the resistance`, "aqua");
              this.recordEvent("naval", `Captured a ${b.kind}`, `${this.saveMeta.heroName} seized an enemy ${b.kind} on the open sea.`, this.currentIsland);
              this.advanceQuest("capture_ship", b.kind, 1);
              this.syncUiState();
            }
            this.aboard = b;
            this.camYaw = b.yaw;
          }
        );
      }
    }
  }

  private updateAmbientWorld(dt: number) {
    const t = this.elapsed;
    // Flickering village hearth lights & volcano
    for (let i = 0; i < this.world.fireLights.length; i++) {
      const fl = this.world.fireLights[i];
      fl.intensity = (fl.distance > 40 ? 30 : 13) + Math.sin(t * 7.3 + i * 2.1) * 2.8 + Math.cos(t * 11.7 + i) * 1.4;
    }
    // Fluttering banners
    for (let i = 0; i < this.world.banners.length; i++) {
      this.world.banners[i].rotation.y = Math.sin(t * 2.6 + i) * 0.18;
    }
    // Shrine crystals & beams
    for (const s of this.world.shrines) {
      const crys = s.beacon.getObjectByName("shrine_crystal");
      if (crys) {
        crys.rotation.y = t * 1.3;
        crys.position.y = 2.6 + Math.sin(t * 2.1) * 0.25;
      }
    }
    // Mythic spirits hover & spin rings
    for (const sp of this.spirits) {
      sp.mesh.position.y = sp.y + Math.sin(t * 1.8) * 0.35;
      const ring = sp.mesh.getObjectByName("spirit_ring");
      if (ring) ring.rotation.z = t * 1.1;
      const core = sp.mesh.getObjectByName("spirit_core");
      if (core) core.rotation.y = t * 2.0;
    }
    // NPC idle animations & floating markers
    for (const n of this.npcs) {
      if (Math.hypot(n.def.x - this.px, n.def.z - this.pz) < 110) {
        n.rig.update(dt, t, 0, { floorY: n.y });
        n.marker.position.y = n.y + 2.85 + Math.sin(t * 2.8 + n.def.x) * 0.14;
      }
    }
    // Waterfall & magma
    if (this.world.waterfall) {
      (this.world.waterfall.material as T.ShaderMaterial).uniforms.uTime.value = t;
    }
    if (this.world.magmaMesh) {
      const m = this.world.magmaMesh.material as T.MeshStandardMaterial;
      m.emissiveIntensity = 1.8 + Math.sin(t * 2.4) * 0.55;
    }
    this.world.windUniform.value = t;
    this.world.wildlife.update(t, dt, this.px, this.pz, this.atmo.isNight());
  }

  private updateParticles(dt: number) {
    const pos = this.particlePoints.geometry.attributes.position as T.BufferAttribute;
    const col = this.particlePoints.geometry.attributes.color as T.BufferAttribute;
    let write = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 9.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const k = clamp(p.life / p.maxLife, 0, 1);
      pos.setXYZ(write, p.x, p.y, p.z);
      col.setXYZ(write, p.r * k, p.g * k, p.b * k);
      write++;
    }
    for (let i = write; i < this.maxParticles; i++) {
      pos.setXYZ(i, 0, -9999, 0);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as T.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(1 + t * r.maxScale);
      (r.mesh.material as T.MeshBasicMaterial).opacity = (1 - t) * 0.9;
    }
  }

  private updateCamera(dt: number) {
    if (this.titleOrbit) {
      const a = this.elapsed * 0.08 + 0.4;
      this.camera.position.set(-220 + Math.cos(a) * 68, 28 + Math.sin(a * 0.7) * 5, 240 + Math.sin(a) * 68);
      this.camera.lookAt(-226, 8, 244);
      return;
    }

    if (this.firstPerson && !this.aboard) {
      this.camera.position.set(this.px, this.py + 1.82, this.pz);
      this.tmpVec.set(
        this.px + Math.sin(this.camYaw) * Math.cos(this.camPitch) * 12,
        this.py + 1.82 - Math.sin(this.camPitch) * 12,
        this.pz + Math.cos(this.camYaw) * Math.cos(this.camPitch) * 12
      );
      this.camera.lookAt(this.tmpVec);
      return;
    }

    const desiredDist = this.aboard
      ? this.aboard.kind === "galleon" || this.aboard.kind === "caravel"
        ? 24
        : 13
      : 8.2;
    this.camDist = lerp(this.camDist, desiredDist, clamp(dt * 4, 0, 1));
    const hDist = Math.cos(this.camPitch) * this.camDist;
    const vDist = Math.sin(this.camPitch) * this.camDist + (this.aboard ? 3.8 : 2.1);

    const tx = this.px - Math.sin(this.camYaw) * hDist;
    const tz = this.pz - Math.cos(this.camYaw) * hDist;
    const minCamY = Math.max(0.85, getTerrainHeight(tx, tz) + 1.25);
    const ty = Math.max(minCamY, this.py + vDist);

    const smooth = clamp(dt * 10, 0, 1);
    this.camPos.x = lerp(this.camPos.x, tx, smooth);
    this.camPos.y = lerp(this.camPos.y, ty, smooth);
    this.camPos.z = lerp(this.camPos.z, tz, smooth);

    if (this.shake > 0.01) {
      this.camera.position.set(
        this.camPos.x + (Math.random() - 0.5) * this.shake,
        this.camPos.y + (Math.random() - 0.5) * this.shake,
        this.camPos.z + (Math.random() - 0.5) * this.shake
      );
    } else {
      this.camera.position.copy(this.camPos);
    }

    this.camLook.set(
      this.px + Math.sin(this.camYaw) * 2.2,
      this.py + (this.aboard ? 2.4 : 1.55),
      this.pz + Math.cos(this.camYaw) * 2.2
    );
    this.camera.lookAt(this.camLook);
  }

  private emitHud() {
    let boss: HudSnapshot["boss"] = null;
    for (const e of this.enemies) {
      if (e.alive && e.boss && Math.hypot(e.x - this.px, e.z - this.pz) < 55) {
        boss = {
          name: e.name,
          title: e.title ?? "Commander",
          hp: Math.round(e.hp),
          maxHp: e.maxHp,
          accent: e.archetype === "boss_toribio" ? "#a855f7" : e.archetype === "boss_vargas" ? "#ef4444" : "#f97316",
        };
        break;
      }
    }

    const tracked = this.quests.find((q) => q.tracked && q.status === "active") ?? this.quests.find((q) => q.status === "active");
    const trackedDef = tracked ? QUEST_MAP[tracked.questId] : null;

    const compassMarkers: HudSnapshot["compassMarkers"] = [];
    const addMarker = (id: string, label: string, x: number, z: number, kind: HudSnapshot["compassMarkers"][number]["kind"], color: string) => {
      const dist = Math.round(Math.hypot(x - this.px, z - this.pz));
      const ang = Math.atan2(x - this.px, z - this.pz);
      compassMarkers.push({ id, label, bearing: angleDelta(this.camYaw, ang), distance: dist, kind, color });
    };
    if (this.waypoint) addMarker("wp", this.waypoint.label, this.waypoint.x, this.waypoint.z, "waypoint", "#fbbf24");
    for (const isl of ISLANDS) {
      if (Math.hypot(isl.x - this.px, isl.z - this.pz) > isl.radius * 0.8) {
        addMarker(`isl_${isl.id}`, isl.name, isl.x, isl.z, "island", this.liberated.has(isl.id) ? "#2dd4bf" : "#f87171");
      }
    }
    for (const s of this.world.shrines) {
      if (!s.awakened && Math.hypot(s.x - this.px, s.z - this.pz) < 280) {
        addMarker(`sh_${s.islandId}`, s.name, s.x, s.z, "shrine", "#38bdf8");
      }
    }

    const nearStorage = this.world.vaults.some((v) => Math.hypot(v.x - this.px, v.z - this.pz) < 12) || Boolean(this.aboard);

    this.cb.onHud({
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      spirit: Math.round(this.spirit),
      maxSpirit: this.maxSpirit,
      stamina: Math.round(this.stamina),
      maxStamina: this.maxStamina,
      level: this.level,
      xp: this.xp,
      xpNext: xpForLevel(this.level),
      gold: this.gold,
      pearls: this.pearls,
      equippedWeapon: this.equippedWeapon,
      unlockedWeapons: Array.from(this.unlockedWeapons),
      weaponCooldown: this.weaponCd,
      sunburstCd: this.sunburstCd,
      sunburstMaxCd: this.sunburstMaxCd,
      conchCd: this.conchCd,
      conchMaxCd: this.conchMaxCd,
      shieldActive: this.shieldTimer,
      chargeRatio: this.charge,
      playerX: this.px,
      playerY: this.py,
      playerZ: this.pz,
      playerYaw: this.pYaw,
      cameraYaw: this.camYaw,
      speed: this.aboard ? Math.abs(this.aboard.speed) : Math.hypot(this.pvx, this.pvz),
      aboard: this.aboard ? { id: this.aboard.id, kind: this.aboard.kind, speed: this.aboard.speed } : null,
      swimming: this.swimming,
      firstPerson: this.firstPerson,
      currentIsland: this.currentIsland,
      timeOfDay: this.timeOfDay,
      timeLabel: getTimeLabel(this.timeOfDay),
      fps: this.fps,
      frameMs: this.frameMs,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      effectiveQuality: this.effectiveQuality,
      prompt: this.currentPrompt?.prompt ?? null,
      boss,
      damageFlash: this.damageFlash,
      hitMarker: this.hitMarker,
      waypoint: this.waypoint,
      trackedQuest:
        tracked && trackedDef
          ? {
              id: trackedDef.id,
              title: trackedDef.title,
              objectives: trackedDef.objectives.map((o) => {
                const cur = tracked.progress[o.id] ?? 0;
                return { label: o.label, current: cur, target: o.target, done: cur >= o.target };
              }),
            }
          : null,
      liberatedCount: this.liberated.size,
      totalIslands: ISLANDS.length,
      shrinesCount: this.awakened.size,
      nearbyEnemies: this.enemies
        .filter((e) => e.alive && Math.hypot(e.x - this.px, e.z - this.pz) < 130)
        .map((e) => ({ x: e.x, z: e.z, boss: e.boss })),
      nearbyAllies: this.npcs
        .filter((n) => Math.hypot(n.def.x - this.px, n.def.z - this.pz) < 130)
        .map((n) => ({ x: n.def.x, z: n.def.z, role: n.def.role })),
      nearbyBoats: this.boats
        .filter((b) => Math.hypot(b.x - this.px, b.z - this.pz) < 220)
        .map((b) => ({ x: b.x, z: b.z, kind: b.kind, captured: b.captured })),
      nearbyChests: this.world.chests
        .filter((c) => !c.looted && Math.hypot(c.x - this.px, c.z - this.pz) < 130)
        .map((c) => ({ x: c.x, z: c.z })),
      nearbySpirits: this.spirits
        .filter((s) => Math.hypot(s.x - this.px, s.z - this.pz) < 180)
        .map((s) => ({ x: s.x, z: s.z, blessed: s.blessed })),
      compassMarkers,
      banner: this.banner ? { title: this.banner.title, subtitle: this.banner.subtitle, tone: this.banner.tone } : null,
      nearStorage,
      nearCraft: nearStorage,
      campaignComplete: this.campaignComplete,
      saving: this.saving,
      lastSavedAt: this.lastSavedAt,
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    if (this.renderer) {
      const el = this.renderer.domElement;
      el.removeEventListener("mousedown", this.onMouseDown);
      el.removeEventListener("wheel", this.onWheel);
      el.removeEventListener("dblclick", this.onDblClick);
      el.removeEventListener("contextmenu", this.onContextMenu);
      this.renderer.dispose();
    }
    this.sound.dispose();
  }
}
