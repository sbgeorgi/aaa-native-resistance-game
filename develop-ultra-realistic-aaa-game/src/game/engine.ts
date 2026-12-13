import * as T from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  ITEMS,
  QUEST_MAP,
  QUESTS,
  RECIPES,
  STARTER_BACKPACK,
  STARTER_STORAGE,
  WEAPON_ORDER,
  WEAPONS,
  type WeaponId,
} from "@/lib/catalog";
import type { FullSave, SavePayload } from "@/lib/save-types";
import { CharacterActor, type RigKind } from "./actor";
import { type GameAssets, cloneArayaNode, loadGameAssets } from "./assets";
import { EffectsSystem } from "./effects";
import { InputManager } from "./input";
import {
  buildBird,
  buildCiguapa,
  buildDolphin,
  buildHupia,
  buildLandAnimal,
  buildMaboya,
  buildSeaTurtle,
  buildStormSerpent,
} from "./procedural";
import { SkySeaSystem } from "./sky-sea";
import { SoundEngine } from "./sound";
import { type BuiltWorld, buildArchipelago } from "./terrain";
import {
  DEFAULT_SETTINGS,
  type ActiveDialogue,
  type BossBarInfo,
  type DialogueChoice,
  type FloatingDamage,
  type GameMode,
  type GameSettings,
  type HeroId,
  type HudSnapshot,
  type InventorySlot,
  type PlayerStats,
  type QuestState,
  type RadarBlip,
  type ToastNotice,
  type WeatherMode,
  type WorldMarker,
} from "./types";
import {
  ISLANDS,
  ISLAND_MAP,
  WORLD_HALF,
  angleDelta,
  clamp,
  dist2D,
  findRegion,
  getHeight,
  islandPierPos,
  lerp,
  makeRng,
} from "./world";

interface VesselEntity {
  id: string;
  kind: "canoe" | "launch" | "caravel" | "galleon";
  mesh: T.Object3D;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  enemy: boolean;
  seized: boolean;
  bobPhase: number;
}

interface EnemyEntity {
  id: string;
  islandId: string;
  archetype: "raider" | "marksman" | "heavy" | "captain" | "inquisitor" | "governor" | "maboya" | "serpent";
  name: string;
  title?: string;
  isBoss: boolean;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  yaw: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  damage: number;
  speed: number;
  range: number;
  cooldown: number;
  atkAnim: number;
  hurtAnim: number;
  deadTimer: number;
  alive: boolean;
  actor?: CharacterActor;
  customMesh?: T.Group;
  serpentSegs?: T.Mesh[];
}

interface NpcEntity {
  id: string;
  name: string;
  role: string;
  islandId: string;
  kind: "elder" | "shaman" | "merchant" | "crafter" | "defender" | "villager";
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeZ: number;
  yaw: number;
  wanderAngle: number;
  wanderTimer: number;
  atkCd: number;
  atkAnim: number;
  actor: CharacterActor;
  greeting: string;
  lore: string;
}

interface SpiritEntity {
  key: string;
  kind: "hupia" | "ciguapa";
  name: string;
  x: number;
  y: number;
  z: number;
  mesh: T.Group;
  communed: boolean;
  phase: number;
}

interface Projectile {
  mesh: T.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  damage: number;
  fromPlayer: boolean;
  color: number;
  knockback: number;
  critChance: number;
}

interface WildlifeEntity {
  kind: "bird" | "dolphin" | "turtle" | "giant_turtle" | "iguana" | "hutia" | "boar";
  group: T.Group;
  wingL?: T.Mesh;
  wingR?: T.Mesh;
  cx: number;
  cz: number;
  radius: number;
  angle: number;
  speed: number;
  baseY: number;
  phase: number;
}

export class GameEngine {
  private container: HTMLElement;
  private onHud: (snap: HudSnapshot) => void;
  private onOpenModal: (modal: "inventory" | "storage" | "craft" | null) => void;
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera: T.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private assets: GameAssets | null = null;
  private skySea: SkySeaSystem | null = null;
  private world: BuiltWorld | null = null;
  private effects: EffectsSystem | null = null;
  private sound = new SoundEngine();
  private input = new InputManager();

  private rafId = 0;
  private disposed = false;
  private lastNow = 0;
  private simTime = 0;
  private hudTimer = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private liveFps = 60;
  private liveMs = 16.6;
  private adaptiveDpr = 1;
  private effectiveQuality = "High";
  private useComposer = true;

  // Game mode & settings
  private mode: GameMode = "title";
  private loading = true;
  private loadProgress = 0;
  private loadLabel = "Awakening the Isles…";
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private uiBlocked = false;

  // Player state
  private heroId: HeroId = "amana";
  private heroName = "Amana";
  private playerActor: CharacterActor | null = null;
  private px = -156;
  private py = 3;
  private pz = 176;
  private pvx = 0;
  private pvy = 0;
  private pvz = 0;
  private pyaw = 0.65;
  private camYaw = 0.65;
  private camPitch = 0.28;
  private firstPerson = false;
  private grounded = true;
  private swimming = false;
  private aboardIdx = -1;
  private hp = 120;
  private maxHp = 120;
  private stamina = 100;
  private maxStamina = 100;
  private spirit = 45;
  private maxSpirit = 100;
  private level = 1;
  private xp = 0;
  private guanin = 35;
  private equippedWeapon: WeaponId = "tidecall";
  private unlockedWeapons: WeaponId[] = ["tidecall", "macana", "azagaya", "bow", "dagger"];
  private weaponTiers: Record<string, number> = {};
  private atkCd = 0;
  private atkAnim = 0;
  private atkStyle: "cast" | "slash" | "thrust" | "bow" | "gun" = "cast";
  private surgeCd = 0;
  private dodgeCd = 0;
  private dodgeTimer = 0;
  private shieldTimer = 0;
  private buffKind: "strength" | "haste" | "ward" | null = null;
  private buffTimer = 0;
  private spiritVision = false;
  private hurtFlash = 0;
  private hitMarker = 0;
  private shake = 0;
  private stepTimer = 0;
  private timeOfDay = 7.6;
  private weather: WeatherMode = "golden";
  private stormFlashTimer = 8;
  private alertLevel = 0;
  private victory = false;
  private savedAt = 0;

  // Progression
  private backpack: InventorySlot[] = [];
  private storage: InventorySlot[] = [];
  private quests: QuestState[] = [];
  private activeQuestId = "main_dawn";
  private liberatedIslands = new Set<string>();
  private awakenedShrines = new Set<string>();
  private defeatedBosses = new Set<string>();
  private discoveredCodex = new Set<string>();
  private markers = new Map<string, string>();
  private stats: PlayerStats = {
    enemiesDefeated: 0,
    bossesSlain: 0,
    shipsSeized: 0,
    chestsOpened: 0,
    spiritsCommuned: 0,
    distanceTraveled: 0,
    playSeconds: 0,
  };
  private waypoint: { x: number; z: number; label: string } | null = null;
  private currentRegionId = "";
  private regionBanner: { title: string; subtitle: string; at: number } | null = null;
  private dialogue: ActiveDialogue | null = null;
  private toasts: ToastNotice[] = [];
  private damages: FloatingDamage[] = [];
  private nextToastId = 1;
  private nextDmgId = 1;
  private currentPrompt: { key: string; text: string; kind: string; run: () => void } | null = null;

  // Entities
  private vessels: VesselEntity[] = [];
  private enemies: EnemyEntity[] = [];
  private npcs: NpcEntity[] = [];
  private spirits: SpiritEntity[] = [];
  private projectiles: Projectile[] = [];
  private wildlife: WildlifeEntity[] = [];
  private entityGroup = new T.Group();
  private scratchV = new T.Vector3();
  private camPos = new T.Vector3(-120, 26, 220);
  private camLook = new T.Vector3(-165, 6, 180);
  private fireLights: T.PointLight[] = [];
  private heroLight: T.PointLight;

  constructor(
    container: HTMLElement,
    onHud: (snap: HudSnapshot) => void,
    onOpenModal: (modal: "inventory" | "storage" | "craft" | null) => void
  ) {
    this.container = container;
    this.onHud = onHud;
    this.onOpenModal = onOpenModal;

    this.renderer = new T.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new T.PerspectiveCamera(this.settings.fov, w / Math.max(1, h), 0.25, 2200);

    // Subtle procedural IBL environment so PBR metals, water, and skin gleam realistically
    const pmrem = new T.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    pmrem.dispose();

    // Post-processing composer (bypassed in 160 FPS mode for raw frame rate)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new T.Vector2(w, h), 0.28, 0.55, 0.92);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Pooled warm flickering fire lights (repositioned to nearest braziers/campfires)
    for (let i = 0; i < 2; i++) {
      const pl = new T.PointLight(0xff9a3c, 0, 28, 1.8);
      this.scene.add(pl);
      this.fireLights.push(pl);
    }
    this.heroLight = new T.PointLight(0x2dd4bf, 0, 18, 1.6);
    this.scene.add(this.heroLight);

    this.scene.add(this.entityGroup);
    this.input.attach(this.renderer.domElement);
    window.addEventListener("resize", this.onResize);

    this.init();
  }

  private async init() {
    try {
      const assets = await loadGameAssets((p, label) => {
        this.loadProgress = p;
        this.loadLabel = label;
        this.emitHud();
      }, this.renderer.capabilities.getMaxAnisotropy());
      if (this.disposed) return;
      this.assets = assets;

      this.loadLabel = "Raising the Sovereign Archipelago…";
      this.emitHud();

      const lightweight = (navigator.hardwareConcurrency || 4) <= 2;
      this.skySea = new SkySeaSystem(this.scene, assets, lightweight);
      this.world = buildArchipelago(this.scene, assets, lightweight);
      this.effects = new EffectsSystem(this.scene, assets);

      this.resetToFresh("amana", "Amana");
      this.applySettings(this.settings);
      this.loading = false;
      this.loadProgress = 1;
      this.loadLabel = "Ready";
      this.emitHud();

      this.lastNow = performance.now();
      this.loop(this.lastNow);
    } catch (err) {
      console.error("Engine init failed:", err);
      this.loadLabel = "Failed to load 3D assets — please reload";
      this.emitHud();
    }
  }

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
  };

  applySettings(next: GameSettings) {
    this.settings = { ...next };
    this.sound.configure(next.sound, next.volume);
    this.camera.fov = next.fov;
    this.camera.updateProjectionMatrix();

    const maxDpr = window.devicePixelRatio || 1;
    if (next.quality === "fps160") {
      this.adaptiveDpr = Math.min(1.0, maxDpr);
      this.renderer.setPixelRatio(this.adaptiveDpr);
      this.renderer.shadowMap.enabled = false;
      this.skySea?.setShadowResolution(0);
      this.skySea?.setReflection(false);
      this.useComposer = false;
      this.effectiveQuality = "160 FPS";
    } else if (next.quality === "ultra") {
      this.adaptiveDpr = Math.min(2.0, maxDpr);
      this.renderer.setPixelRatio(this.adaptiveDpr);
      this.renderer.shadowMap.enabled = true;
      this.skySea?.setShadowResolution(2048);
      this.skySea?.setReflection(true);
      this.useComposer = next.bloom;
      this.effectiveQuality = "Ultra";
    } else if (next.quality === "high") {
      this.adaptiveDpr = Math.min(1.5, maxDpr);
      this.renderer.setPixelRatio(this.adaptiveDpr);
      this.renderer.shadowMap.enabled = true;
      this.skySea?.setShadowResolution(1024);
      this.skySea?.setReflection(true);
      this.useComposer = next.bloom;
      this.effectiveQuality = "High";
    } else {
      // Auto
      this.adaptiveDpr = Math.min(1.25, maxDpr);
      this.renderer.setPixelRatio(this.adaptiveDpr);
      this.renderer.shadowMap.enabled = true;
      this.skySea?.setShadowResolution(1024);
      this.skySea?.setReflection(true);
      this.useComposer = next.bloom;
      this.effectiveQuality = "Auto · High";
    }
    this.emitHud();
  }

  private clearEntities() {
    this.playerActor?.dispose(this.scene);
    this.playerActor = null;
    for (const e of this.enemies) {
      e.actor?.dispose(this.scene);
      if (e.customMesh) this.entityGroup.remove(e.customMesh);
    }
    for (const n of this.npcs) n.actor.dispose(this.scene);
    for (const v of this.vessels) this.entityGroup.remove(v.mesh);
    for (const s of this.spirits) this.entityGroup.remove(s.mesh);
    for (const p of this.projectiles) {
      this.entityGroup.remove(p.mesh);
      p.mesh.geometry.dispose();
    }
    for (const w of this.wildlife) this.entityGroup.remove(w.group);
    this.enemies = [];
    this.npcs = [];
    this.vessels = [];
    this.spirits = [];
    this.projectiles = [];
    this.wildlife = [];
  }

  private spawnWorldEntities() {
    if (!this.assets || !this.world) return;
    const assets = this.assets;
    this.clearEntities();

    // Hero actor (Amana uses Tideborn's braided rig; Araya uses Araya's guardian rig!)
    this.playerActor = new CharacterActor(assets, this.scene, this.heroId === "araya" ? "araya" : "amana", {
      scale: 1.04,
    });
    this.playerActor.setWeapon(this.equippedWeapon);

    // Sync shrines, chests, forages from saved markers
    for (const sh of this.world.shrines) {
      const awake = this.awakenedShrines.has(sh.id);
      const mat = sh.crystal.material as T.MeshStandardMaterial;
      mat.color.setHex(awake ? 0x2dd4bf : 0xf59e0b);
      mat.emissive.setHex(awake ? 0x14b8a6 : 0xb45309);
      mat.emissiveIntensity = awake ? 2.2 : 0.85;
    }
    for (const ch of this.world.chests) {
      ch.opened = this.markers.has(ch.key);
      ch.lid.rotation.x = ch.opened ? -1.45 : 0;
    }
    for (const f of this.world.forages) {
      f.collected = this.markers.has(f.key);
      f.mesh.scale.setScalar(f.collected ? 0.55 : 1.0);
    }

    // Spawn vessels (canoes, launches, caravels, galleons)
    const addBoat = (
      id: string,
      kind: VesselEntity["kind"],
      x: number,
      z: number,
      yaw: number,
      enemy: boolean
    ) => {
      let mesh: T.Object3D;
      if (kind === "galleon") {
        mesh = cloneArayaNode(assets, "galleon");
        mesh.scale.setScalar(1.18);
      } else if (kind === "caravel") {
        mesh = assets.tideborn.caravel.clone(true);
        mesh.scale.setScalar(1.1);
      } else if (kind === "launch") {
        mesh = assets.tideborn.launch.clone(true);
      } else {
        mesh = this.vessels.length % 2 === 0 ? assets.tideborn.canoe.clone(true) : cloneArayaNode(assets, "canoe");
      }
      mesh.position.set(x, 0, z);
      mesh.rotation.y = -yaw;
      this.entityGroup.add(mesh);
      this.vessels.push({
        id,
        kind,
        mesh,
        x,
        z,
        yaw,
        speed: 0,
        enemy,
        seized: !enemy,
        bobPhase: Math.random() * 6.28,
      });
    };

    for (const isl of ISLANDS) {
      const p = islandPierPos(isl);
      const outX = Math.cos(isl.harborAngle);
      const outZ = Math.sin(isl.harborAngle);
      // Friendly canoe moored by each pier
      addBoat(`canoe_${isl.id}`, "canoe", p.x + outX * 14, p.z + outZ * 14, isl.harborAngle + 0.5, false);
      if (isl.biome === "capital") {
        addBoat("canoe_cap_2", "canoe", p.x + outX * 18 - outZ * 12, p.z + outZ * 18 + outX * 12, 0.2, false);
        addBoat("launch_cap", "launch", p.x + outX * 36 + outZ * 20, p.z + outZ * 36 - outX * 20, 1.8, true);
      }
      if (isl.biome === "tropical" || isl.biome === "cliff" || isl.biome === "lagoon") {
        addBoat(`caravel_${isl.id}`, "caravel", p.x + outX * 48, p.z + outZ * 48, isl.harborAngle + 1.4, true);
      }
      if (isl.biome === "fortress") {
        addBoat("galleon_fort_1", "galleon", p.x - 28, p.z + 48, 0.3, true);
        addBoat("galleon_fort_2", "galleon", p.x + 32, p.z + 52, -0.4, true);
        addBoat("caravel_fort", "caravel", p.x, p.z + 72, 1.1, true);
      }
    }
    // Iconic central-sea patrolling galleon visible from Aroa-Yara's bay
    addBoat("galleon_sea", "galleon", -25, 95, 0.9, true);

    // Spawn NPCs & allied defenders
    const addNpc = (
      id: string,
      name: string,
      role: string,
      islandId: string,
      kind: NpcEntity["kind"],
      x: number,
      z: number,
      rig: RigKind,
      greeting: string,
      lore: string,
      weapon?: WeaponId
    ) => {
      const y = Math.max(0.2, getHeight(x, z));
      const actor = new CharacterActor(assets, this.scene, rig, {
        scale: kind === "elder" ? 1.02 : kind === "defender" ? 1.04 : 0.98,
        tint: kind === "shaman" ? 0xcffafe : kind === "merchant" ? 0xfef3c7 : undefined,
      });
      if (weapon) actor.setWeapon(weapon);
      actor.root.position.set(x, y, z);
      this.npcs.push({
        id,
        name,
        role,
        islandId,
        kind,
        x,
        y,
        z,
        homeX: x,
        homeZ: z,
        yaw: Math.random() * 6.28,
        wanderAngle: Math.random() * 6.28,
        wanderTimer: 2 + Math.random() * 3,
        atkCd: 0,
        atkAnim: 0,
        actor,
        greeting,
        lore,
      });
    };

    const cap = ISLAND_MAP.aroa_yara;
    const cpx = cap.x + cap.plazaOffset.x;
    const cpz = cap.z + cap.plazaOffset.z;
    addNpc(
      "elder_iri",
      "Elder Iri",
      "Cacique's Counselor",
      "aroa_yara",
      "elder",
      cpx - 4,
      cpz + 4,
      "islander",
      "Red sails broke the dawn horizon! Drive their raiders from the northeast shore, then climb to the Sun Gate above our batey.",
      "Our grandmothers joined the villages of Aroa and Yara around this stone ring so no storm or fleet could ever divide us."
    );
    addNpc(
      "elder_ina",
      "Elder Ina",
      "Keeper of the Hearth",
      "aroa_yara",
      "elder",
      cpx + 5,
      cpz + 3,
      "villager",
      "Rest by the fire when your wounds ache, child of the tide. Our casabe and bija salves are yours.",
      "Every island holds a sleeping Zemí altar. Awaken them all and your vitality will rival the ancient guardians."
    );
    addNpc(
      "boinayel",
      "Behique Boinayel",
      "Shaman of Rain & Spirits",
      "aroa_yara",
      "shaman",
      cpx - 8,
      cpz - 6,
      "islander",
      "Press T to open your Cohoba Spirit Vision. The Hupia drift near old stones, and the volcano Coabey trembles with Guabancex's wrath.",
      "Atabey breathes in the fresh springs and turning tides; Yúcahu lives in the yuca root and golden sun. Honor both."
    );
    addNpc(
      "merchant_yuca",
      "Merchant Yuca",
      "Market Trader",
      "aroa_yara",
      "merchant",
      cpx + 14,
      cpz - 9,
      "villager",
      "Fresh salves, feathered arrows, and fair guanín for any relics you reclaim from the invaders!",
      "Before the iron ships arrived, our canoes traded flint, pearls, and hammered guanín from island to island."
    );
    addNpc(
      "crafter_guani",
      "Guaní the Artisan",
      "Weaponsmith & Carver",
      "aroa_yara",
      "crafter",
      cpx + 11,
      cpz + 12,
      "islander",
      "Bring me guayacán timber, flint, pearls, or guanín medallions and I will elevate your weapons to rival any steel!",
      "A macana edged with true island flint and blessed with guanín strikes harder than a conquistador's boast."
    );

    // Roaming citizens & armed defenders in Aroa-Yara for GTA-city liveliness!
    const rng = makeRng(808);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r = 10 + rng() * 20;
      const isDef = i < 4;
      addNpc(
        `cap_npc_${i}`,
        isDef ? "Shore Defender" : "Aroa-Yara Citizen",
        isDef ? "Resistance Warrior" : "Villager",
        "aroa_yara",
        isDef ? "defender" : "villager",
        cpx + Math.cos(a) * r,
        cpz + Math.sin(a) * r,
        i % 2 === 0 ? "villager" : "islander",
        isDef ? "We hold the beach with you, guardian! Strike true!" : "May the tide carry you safely home.",
        "Our children are safe in the high caves until the last red sail is gone.",
        isDef ? "azagaya" : undefined
      );
    }

    // Elders & defenders on other friendly islands
    for (const isl of ISLANDS) {
      if (isl.id === "aroa_yara" || isl.biome === "fortress" || isl.biome === "volcano") continue;
      const ipx = isl.x + isl.plazaOffset.x;
      const ipz = isl.z + isl.plazaOffset.z;
      addNpc(
        `elder_${isl.id}`,
        isl.elderName,
        "Island Elder",
        isl.id,
        "elder",
        ipx + 3,
        ipz + 3,
        "villager",
        `Welcome to ${isl.name}. ${isl.lore}`,
        `Seek the ${isl.shrineName} on our ridge once the shore is clear.`
      );
      for (let d = 0; d < 2; d++) {
        addNpc(
          `def_${isl.id}_${d}`,
          `${isl.name} Defender`,
          "Resistance Warrior",
          isl.id,
          "defender",
          ipx + (d === 0 ? -7 : 7),
          ipz - 6,
          d === 0 ? "islander" : "villager",
          "Stand fast — together we reclaim these waters!",
          "Our ancestors carved these shores and our voices still guard them.",
          "azagaya"
        );
      }
    }

    // Spawn enemies & villains across islands
    const addEnemy = (
      id: string,
      islandId: string,
      archetype: EnemyEntity["archetype"],
      x: number,
      z: number,
      customName?: string,
      customTitle?: string
    ) => {
      if (this.defeatedBosses.has(id)) return;
      const y = Math.max(0.1, getHeight(x, z));
      const isBoss = ["captain", "inquisitor", "governor", "serpent"].includes(archetype);
      const specs: Record<EnemyEntity["archetype"], { hp: number; dmg: number; spd: number; rng: number; name: string }> = {
        raider: { hp: 75, dmg: 11, spd: 4.4, rng: 2.4, name: "Expedition Raider" },
        marksman: { hp: 60, dmg: 14, spd: 3.4, rng: 24, name: "Arquebusier" },
        heavy: { hp: 145, dmg: 22, spd: 3.0, rng: 2.9, name: "Ironclad Halberdier" },
        captain: { hp: 320, dmg: 24, spd: 5.0, rng: 3.2, name: "Corsair Captain" },
        inquisitor: { hp: 340, dmg: 22, spd: 4.0, rng: 26, name: "Inquisitor-Alchemist" },
        governor: { hp: 680, dmg: 32, spd: 5.2, rng: 3.6, name: "Governor-General" },
        maboya: { hp: 165, dmg: 20, spd: 5.4, rng: 2.8, name: "Maboya Shadow Fiend" },
        serpent: { hp: 620, dmg: 28, spd: 4.5, rng: 28, name: "Guabancex's Herald" },
      };
      const sp = specs[archetype];
      let actor: CharacterActor | undefined;
      let customMesh: T.Group | undefined;
      let serpentSegs: T.Mesh[] | undefined;

      if (archetype === "maboya") {
        customMesh = buildMaboya();
        customMesh.position.set(x, y, z);
        this.entityGroup.add(customMesh);
      } else if (archetype === "serpent") {
        const s = buildStormSerpent();
        customMesh = s.group;
        serpentSegs = s.segments;
        customMesh.position.set(x, y + 2, z);
        this.entityGroup.add(customMesh);
      } else {
        const rig: RigKind = archetype === "raider" || archetype === "captain" ? "expedition" : "invader";
        actor = new CharacterActor(assets, this.scene, rig, {
          scale: archetype === "governor" ? 1.48 : archetype === "captain" ? 1.24 : archetype === "heavy" ? 1.22 : 1.0,
          tint:
            archetype === "governor"
              ? 0xfcd34d
              : archetype === "inquisitor"
                ? 0xc4b5fd
                : archetype === "heavy"
                  ? 0x94a3b8
                  : archetype === "captain"
                    ? 0xfca5a5
                    : undefined,
          metalness: archetype === "governor" ? 0.55 : archetype === "heavy" ? 0.45 : 0.18,
          isBoss,
          capeColor:
            archetype === "governor"
              ? 0x7f1d1d
              : archetype === "captain"
                ? 0x991b1b
                : archetype === "inquisitor"
                  ? 0x4c1d95
                  : undefined,
        });
        actor.setWeapon(
          archetype === "marksman"
            ? "arquebus"
            : archetype === "inquisitor"
              ? "tidecall"
              : archetype === "heavy"
                ? "azagaya"
                : "cutlass"
        );
        actor.root.position.set(x, y, z);
      }

      this.enemies.push({
        id,
        islandId,
        archetype,
        name: customName ?? sp.name,
        title: customTitle,
        isBoss,
        x,
        y,
        z,
        homeX: x,
        homeZ: z,
        yaw: Math.random() * 6.28,
        vx: 0,
        vz: 0,
        hp: sp.hp,
        maxHp: sp.hp,
        damage: sp.dmg,
        speed: sp.spd,
        range: sp.rng,
        cooldown: 0.8 + Math.random(),
        atkAnim: 0,
        hurtAnim: 0,
        deadTimer: 0,
        alive: true,
        actor,
        customMesh,
        serpentSegs,
      });
    };

    for (const isl of ISLANDS) {
      if (this.liberatedIslands.has(isl.id)) continue;
      const outX = Math.cos(isl.harborAngle);
      const outZ = Math.sin(isl.harborAngle);
      const beachX = isl.x + outX * isl.radius * 0.58;
      const beachZ = isl.z + outZ * isl.radius * 0.58;

      if (isl.biome === "volcano") {
        // Mythical Maboya fiends + Guabancex's Herald
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          addEnemy(`maboya_${i}`, isl.id, "maboya", isl.x + 28 + Math.cos(a) * 18, isl.z - 6 + Math.sin(a) * 18);
        }
        if (isl.bossId) {
          addEnemy(isl.bossId, isl.id, "serpent", isl.x + 12, isl.z + 4, isl.bossName, isl.bossTitle);
        }
        continue;
      }

      const count = isl.biome === "fortress" ? 8 : isl.biome === "capital" ? 5 : 6;
      for (let i = 0; i < count; i++) {
        const spread = (i - (count - 1) / 2) * 5.2;
        const ex = (isl.biome === "fortress" ? isl.x : beachX) - outZ * spread + (rng() - 0.5) * 6;
        const ez = (isl.biome === "fortress" ? isl.z + 6 : beachZ) + outX * spread + (rng() - 0.5) * 6;
        const arch: EnemyEntity["archetype"] =
          i % 4 === 3 ? "heavy" : i % 3 === 2 ? "marksman" : "raider";
        addEnemy(`foe_${isl.id}_${i}`, isl.id, arch, ex, ez);
      }

      if (isl.bossId && isl.bossKind) {
        const bx = isl.biome === "fortress" ? isl.x : isl.x + isl.plazaOffset.x + outX * 14;
        const bz = isl.biome === "fortress" ? isl.z - 6 : isl.z + isl.plazaOffset.z + outZ * 14;
        addEnemy(isl.bossId, isl.id, isl.bossKind, bx, bz, isl.bossName, isl.bossTitle);
      }
    }

    // Spawn luminous Hupia spirits & elusive Ciguapa guardians
    const spiritSpots: { key: string; kind: "hupia" | "ciguapa"; name: string; x: number; z: number }[] = [
      { key: "spirit_aroa", kind: "hupia", name: "Hupia of the Sun Gate", x: -206, z: 214 },
      { key: "spirit_maruva", kind: "hupia", name: "Hupia of the Rain Court", x: 238, z: 158 },
      { key: "spirit_itana", kind: "hupia", name: "Hupia of the Solstice", x: -16, z: -246 },
      { key: "spirit_cayama", kind: "hupia", name: "Hupia of the Cliffs", x: 334, z: -172 },
      { key: "spirit_coabey", kind: "hupia", name: "Hupia of the Ashes", x: -404, z: 210 },
      { key: "ciguapa_itabo", kind: "ciguapa", name: "Ciguapa of the Emerald Grove", x: -322, z: -128 },
      { key: "ciguapa_itana", kind: "ciguapa", name: "Ciguapa of the Mist", x: -38, z: -218 },
    ];
    for (const sp of spiritSpots) {
      const mesh = sp.kind === "hupia" ? buildHupia() : buildCiguapa();
      const y = getHeight(sp.x, sp.z);
      mesh.position.set(sp.x, y, sp.z);
      const communed = this.markers.has(sp.key);
      mesh.visible = !communed;
      this.entityGroup.add(mesh);
      this.spirits.push({ ...sp, y, mesh, communed, phase: Math.random() * 6.28 });
    }

    // Spawn rich living wildlife (macaws, gulls, dolphins, sea turtles, giant spirit turtle, iguanas, hutias, boars)
    for (const isl of ISLANDS) {
      for (let i = 0; i < 4; i++) {
        const isMacaw = i % 2 === 0 && isl.biome !== "volcano";
        const b = buildBird(isMacaw ? 0xef4444 : 0xf8fafc);
        this.entityGroup.add(b.group);
        this.wildlife.push({
          kind: "bird",
          group: b.group,
          wingL: b.wingL,
          wingR: b.wingR,
          cx: isl.x,
          cz: isl.z,
          radius: 32 + i * 16,
          angle: i * 1.6 + isl.seed,
          speed: 0.22 + (i % 3) * 0.06,
          baseY: 22 + i * 5,
          phase: Math.random() * 6,
        });
      }
      if (isl.biome !== "fortress" && isl.biome !== "volcano") {
        const kinds: ("iguana" | "hutia" | "boar")[] = ["iguana", "hutia", "boar"];
        kinds.forEach((k, idx) => {
          const a = isl.harborAngle + 1.1 + idx * 1.4;
          const r = isl.radius * 0.42;
          const ax = isl.x + Math.cos(a) * r;
          const az = isl.z + Math.sin(a) * r;
          if (getHeight(ax, az) < 1.5) return;
          const m = buildLandAnimal(k);
          this.entityGroup.add(m);
          this.wildlife.push({
            kind: k,
            group: m,
            cx: ax,
            cz: az,
            radius: 4.5 + idx * 2,
            angle: idx * 2,
            speed: k === "iguana" ? 0.15 : 0.42,
            baseY: 0,
            phase: idx,
          });
        });
      }
    }
    // Dolphins leaping in central sea & turtles in lagoons
    for (const [dx, dz, r] of [
      [-40, 120, 38],
      [90, 20, 44],
      [-140, -60, 40],
      [140, -180, 42],
    ]) {
      const d = buildDolphin();
      this.entityGroup.add(d);
      this.wildlife.push({
        kind: "dolphin",
        group: d,
        cx: dx,
        cz: dz,
        radius: r,
        angle: Math.random() * 6,
        speed: 0.36,
        baseY: -0.2,
        phase: Math.random() * 6,
      });
    }
    for (const [tx, tz] of [
      [-90, 145],
      [-245, -80],
      [165, 110],
    ]) {
      const t = buildSeaTurtle(false);
      this.entityGroup.add(t);
      this.wildlife.push({
        kind: "turtle",
        group: t,
        cx: tx,
        cz: tz,
        radius: 14,
        angle: Math.random() * 6,
        speed: 0.18,
        baseY: -0.15,
        phase: Math.random() * 6,
      });
    }
    // Mythical Giant Sea Guardian Turtle in Itabo's emerald lagoon!
    const giant = buildSeaTurtle(true);
    this.entityGroup.add(giant);
    this.wildlife.push({
      kind: "giant_turtle",
      group: giant,
      cx: -232,
      cz: -92,
      radius: 22,
      angle: 0,
      speed: 0.11,
      baseY: 0.1,
      phase: 0,
    });
  }

  resetToFresh(heroId: HeroId, heroName: string) {
    this.heroId = heroId;
    this.heroName = heroName;
    this.px = -156;
    this.pz = 176;
    this.py = getHeight(this.px, this.pz);
    this.pvx = this.pvy = this.pvz = 0;
    this.pyaw = 0.65;
    this.camYaw = 0.65;
    this.camPitch = 0.26;
    this.aboardIdx = -1;
    this.hp = 120;
    this.maxHp = 120;
    this.stamina = 100;
    this.maxStamina = 100;
    this.spirit = 45;
    this.maxSpirit = 100;
    this.level = 1;
    this.xp = 0;
    this.guanin = 35;
    this.equippedWeapon = "tidecall";
    this.unlockedWeapons = ["tidecall", "macana", "azagaya", "bow", "dagger"];
    this.weaponTiers = {};
    this.liberatedIslands.clear();
    this.awakenedShrines.clear();
    this.defeatedBosses.clear();
    this.discoveredCodex = new Set(["aroa_yara", "bohio", "tidecall", "barbacoa"]);
    this.markers.clear();
    this.activeQuestId = "main_dawn";
    this.timeOfDay = 7.6;
    this.weather = "golden";
    this.victory = false;
    this.stats = {
      enemiesDefeated: 0,
      bossesSlain: 0,
      shipsSeized: 0,
      chestsOpened: 0,
      spiritsCommuned: 0,
      distanceTraveled: 0,
      playSeconds: 0,
    };
    this.backpack = STARTER_BACKPACK.map((it, i) => ({ ...it, slotIndex: i }));
    this.storage = STARTER_STORAGE.map((it, i) => ({ ...it, slotIndex: i }));
    this.quests = QUESTS.map((q) => ({
      questId: q.id,
      status: q.id === "main_dawn" || q.id === "side_offering" ? "active" : "available",
      progress: 0,
      target: q.target,
    }));
    this.dialogue = null;
    this.waypoint = null;
    this.spawnWorldEntities();
  }

  loadSave(save: FullSave) {
    this.heroId = save.heroId === "araya" ? "araya" : "amana";
    this.heroName = save.heroName;
    this.px = save.posX;
    this.pz = save.posZ;
    this.py = Math.max(getHeight(this.px, this.pz), save.posY);
    this.pyaw = save.yaw;
    this.camYaw = save.yaw;
    this.aboardIdx = -1;
    this.hp = Math.max(1, save.hp);
    this.maxHp = save.maxHp;
    this.stamina = save.stamina;
    this.maxStamina = save.maxStamina;
    this.spirit = save.spirit;
    this.maxSpirit = save.maxSpirit;
    this.level = save.level;
    this.xp = save.xp;
    this.guanin = save.guanin;
    this.equippedWeapon = (WEAPON_ORDER.includes(save.equippedWeapon as WeaponId)
      ? save.equippedWeapon
      : "tidecall") as WeaponId;
    this.unlockedWeapons = save.unlockedWeapons.filter((w): w is WeaponId =>
      WEAPON_ORDER.includes(w as WeaponId)
    );
    if (this.unlockedWeapons.length === 0) this.unlockedWeapons = ["tidecall", "macana"];
    this.weaponTiers = { ...save.weaponTiers };
    this.liberatedIslands = new Set(save.liberatedIslands);
    this.awakenedShrines = new Set(save.awakenedShrines);
    this.defeatedBosses = new Set(save.defeatedBosses);
    this.discoveredCodex = new Set(save.discoveredCodex);
    this.activeQuestId = save.activeQuestId;
    this.timeOfDay = save.timeOfDay;
    this.weather = save.weather;
    this.stats = { ...save.stats };
    this.victory = save.victory;
    this.backpack = save.backpack.map((b, i) => ({ ...b, slotIndex: i }));
    this.storage = save.storage.map((s, i) => ({ ...s, slotIndex: i }));
    // Merge with catalog in case new quests exist
    const qMap = new Map(save.quests.map((q) => [q.questId, q]));
    this.quests = QUESTS.map((def) => {
      const ex = qMap.get(def.id);
      return ex
        ? { questId: def.id, status: ex.status, progress: ex.progress, target: def.target }
        : { questId: def.id, status: "available", progress: 0, target: def.target };
    });
    this.markers = new Map(save.markers.map((m) => [m.markerKey, m.kind]));
    this.dialogue = null;
    this.spawnWorldEntities();
    this.setMode("playing");
    const reg = findRegion(this.px, this.pz);
    if (reg) {
      this.currentRegionId = reg.id;
      this.regionBanner = { title: reg.name.toUpperCase(), subtitle: reg.subtitle, at: performance.now() };
    }
    this.toast(
      this.stats.playSeconds < 2 ? "Speak with Elder Iri or repel the shore raiders!" : `Welcome back, ${this.heroName}`,
      this.stats.playSeconds < 2 ? "quest" : "info"
    );
  }

  exportSave(label?: string): SavePayload {
    return {
      label,
      heroId: this.heroId,
      heroName: this.heroName,
      posX: Number(this.px.toFixed(2)),
      posY: Number(this.py.toFixed(2)),
      posZ: Number(this.pz.toFixed(2)),
      yaw: Number(this.pyaw.toFixed(3)),
      hp: Math.round(this.hp),
      maxHp: Math.round(this.maxHp),
      stamina: Math.round(this.stamina),
      maxStamina: Math.round(this.maxStamina),
      spirit: Math.round(this.spirit),
      maxSpirit: Math.round(this.maxSpirit),
      level: this.level,
      xp: this.xp,
      guanin: this.guanin,
      equippedWeapon: this.equippedWeapon,
      unlockedWeapons: [...this.unlockedWeapons],
      weaponTiers: { ...this.weaponTiers },
      liberatedIslands: [...this.liberatedIslands],
      awakenedShrines: [...this.awakenedShrines],
      defeatedBosses: [...this.defeatedBosses],
      discoveredCodex: [...this.discoveredCodex],
      activeQuestId: this.activeQuestId,
      timeOfDay: Number(this.timeOfDay.toFixed(2)),
      weather: this.weather,
      stats: { ...this.stats, playSeconds: Math.round(this.stats.playSeconds), distanceTraveled: Math.round(this.stats.distanceTraveled) },
      victory: this.victory,
      backpack: this.backpack.map((b, i) => ({ itemId: b.itemId, quantity: b.quantity, slotIndex: i })),
      storage: this.storage.map((s, i) => ({ itemId: s.itemId, quantity: s.quantity, slotIndex: i })),
      quests: this.quests.map((q) => ({ ...q })),
      markers: Array.from(this.markers.entries()).map(([markerKey, kind]) => ({ markerKey, kind } as WorldMarker)),
    };
  }

  markSaved() {
    this.savedAt = performance.now();
    this.toast("Journey saved to Chronicle", "save");
    this.emitHud();
  }

  setMode(mode: GameMode) {
    this.mode = mode;
    this.sound.unlock();
    this.input.setActive(mode === "playing" && !this.uiBlocked && !this.dialogue);
    if (mode !== "playing") this.input.releasePointer();
    this.emitHud();
  }

  setUiBlocked(blocked: boolean) {
    this.uiBlocked = blocked;
    this.input.setActive(this.mode === "playing" && !blocked && !this.dialogue);
    if (blocked) this.input.releasePointer();
  }

  startNewGame(heroId: HeroId, heroName: string) {
    this.sound.unlock();
    this.resetToFresh(heroId, heroName);
    this.setMode("playing");
    this.regionBanner = { title: "AROA-YARA", subtitle: "The Sovereign Coast", at: performance.now() };
    this.toast("Speak with Elder Iri or repel the shore raiders!", "quest");
    this.emitHud();
  }

  respawn() {
    const cap = ISLAND_MAP.aroa_yara;
    this.px = cap.fastTravel.x;
    this.pz = cap.fastTravel.z;
    this.py = getHeight(this.px, this.pz) + 0.2;
    this.aboardIdx = -1;
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.hurtFlash = 0;
    this.setMode("playing");
    this.toast("The ancestors carry you back to Aroa-Yara.", "info");
  }

  // ---- Inventory / Storage / Crafting API ----
  private getQty(container: InventorySlot[], itemId: string): number {
    return container.find((s) => s.itemId === itemId)?.quantity ?? 0;
  }

  addItem(itemId: string, qty: number, toStorage = false): boolean {
    if (!ITEMS[itemId] || qty <= 0) return false;
    const list = toStorage ? this.storage : this.backpack;
    const existing = list.find((s) => s.itemId === itemId);
    if (existing) {
      existing.quantity = Math.min(999, existing.quantity + qty);
    } else {
      const cap = toStorage ? 48 : 24;
      if (list.length >= cap) {
        if (!toStorage) {
          this.toast("Backpack full — sent to Barbacoa Vault!", "warn");
          return this.addItem(itemId, qty, true);
        }
        return false;
      }
      list.push({ itemId, quantity: qty, slotIndex: list.length });
    }
    return true;
  }

  private removeItem(container: InventorySlot[], itemId: string, qty: number): boolean {
    const idx = container.findIndex((s) => s.itemId === itemId);
    if (idx === -1 || container[idx].quantity < qty) return false;
    container[idx].quantity -= qty;
    if (container[idx].quantity <= 0) container.splice(idx, 1);
    return true;
  }

  useItem(itemId: string) {
    const def = ITEMS[itemId];
    if (!def || !def.effect) return;
    if (!this.removeItem(this.backpack, itemId, 1)) return;
    if (def.effect.hp) this.hp = Math.min(this.maxHp, this.hp + def.effect.hp);
    if (def.effect.stamina) this.stamina = Math.min(this.maxStamina, this.stamina + def.effect.stamina);
    if (def.effect.spirit) this.spirit = Math.min(this.maxSpirit, this.spirit + def.effect.spirit);
    if (def.effect.buff) {
      this.buffKind = def.effect.buff;
      this.buffTimer = def.effect.duration ?? 20;
    }
    this.sound.play("heal");
    this.effects?.burst(this.px, this.py + 1.2, this.pz, 0x4ade80, 16, 3.5, 0.7, 1.5);
    this.toast(`Used ${def.name}`, "info");
    this.emitHud();
  }

  moveItem(itemId: string, from: "backpack" | "storage", qty: number) {
    const src = from === "backpack" ? this.backpack : this.storage;
    const avail = this.getQty(src, itemId);
    const n = Math.min(avail, Math.max(1, qty));
    if (n <= 0) return;
    if (!this.removeItem(src, itemId, n)) return;
    this.addItem(itemId, n, from === "backpack");
    this.sound.play("ui");
    this.emitHud();
  }

  dropItem(itemId: string, qty = 1) {
    if (this.removeItem(this.backpack, itemId, qty)) {
      this.toast(`Dropped ${ITEMS[itemId]?.name ?? itemId}`, "info");
      this.emitHud();
    }
  }

  craftRecipe(recipeId: string) {
    const rec = RECIPES.find((r) => r.id === recipeId);
    if (!rec) return;
    if (rec.guaninCost && this.guanin < rec.guaninCost) {
      this.toast("Not enough Guanín!", "warn");
      return;
    }
    for (const ing of rec.ingredients) {
      if (this.getQty(this.backpack, ing.itemId) + this.getQty(this.storage, ing.itemId) < ing.qty) {
        this.toast(`Missing ${ITEMS[ing.itemId]?.name ?? ing.itemId}`, "warn");
        return;
      }
    }
    if (rec.guaninCost) this.guanin -= rec.guaninCost;
    for (const ing of rec.ingredients) {
      let rem = ing.qty;
      const inBag = this.getQty(this.backpack, ing.itemId);
      const takeBag = Math.min(inBag, rem);
      if (takeBag > 0) {
        this.removeItem(this.backpack, ing.itemId, takeBag);
        rem -= takeBag;
      }
      if (rem > 0) this.removeItem(this.storage, ing.itemId, rem);
    }
    if (rec.output) {
      this.addItem(rec.output.itemId, rec.output.qty);
      this.toast(`Crafted ${ITEMS[rec.output.itemId].name} ×${rec.output.qty}`, "loot");
    } else if (rec.upgradeWeapon) {
      this.weaponTiers[rec.upgradeWeapon] = (this.weaponTiers[rec.upgradeWeapon] ?? 0) + 1;
      this.toast(`${WEAPONS[rec.upgradeWeapon].name} upgraded to +${this.weaponTiers[rec.upgradeWeapon]}!`, "mythic");
    }
    this.sound.play("quest");
    this.emitHud();
  }

  equipWeapon(id: WeaponId) {
    if (!this.unlockedWeapons.includes(id)) return;
    this.equippedWeapon = id;
    this.playerActor?.setWeapon(id);
    this.sound.play("ui");
    this.emitHud();
  }

  setActiveQuest(id: string) {
    const q = this.quests.find((x) => x.questId === id);
    if (!q) return;
    if (q.status === "available") q.status = "active";
    this.activeQuestId = id;
    const def = QUEST_MAP[id];
    if (def) this.waypoint = { x: def.targetPos.x, z: def.targetPos.z, label: def.title };
    this.sound.play("ui");
    this.emitHud();
  }

  setWaypoint(x: number, z: number, label = "Waypoint") {
    this.waypoint = { x, z, label };
    this.sound.play("ui");
    this.emitHud();
  }

  clearWaypoint() {
    this.waypoint = null;
    this.emitHud();
  }

  fastTravel(islandId: string) {
    const isl = ISLAND_MAP[islandId];
    if (!isl) return;
    if (islandId !== "aroa_yara" && !this.liberatedIslands.has(islandId) && !this.awakenedShrines.has(`shrine_${islandId}`)) {
      this.toast("Liberate this island or awaken its shrine to fast travel.", "warn");
      return;
    }
    this.aboardIdx = -1;
    this.px = isl.fastTravel.x;
    this.pz = isl.fastTravel.z;
    this.py = getHeight(this.px, this.pz) + 0.3;
    this.pvx = this.pvy = this.pvz = 0;
    this.sound.play("shrine");
    this.regionBanner = { title: isl.name.toUpperCase(), subtitle: isl.subtitle, at: performance.now() };
    this.emitHud();
  }

  setTimeOfDay(hour: number) {
    this.timeOfDay = ((hour % 24) + 24) % 24;
    this.emitHud();
  }

  setWeather(w: WeatherMode) {
    this.weather = w;
    this.emitHud();
  }

  setTouchMove(x: number, y: number) {
    this.input.touchMoveX = x;
    this.input.touchMoveY = y;
  }

  triggerTouchAction(action: "attack" | "surge" | "jump" | "interact" | "dodge" | "spirit" | "ultimate") {
    this.sound.unlock();
    if (action === "attack") this.input.attackJustPressed = true;
    if (action === "surge") this.input.surgeJustPressed = true;
    if (action === "jump") this.input.jumpJustPressed = true;
    if (action === "interact") this.input.interactJustPressed = true;
    if (action === "dodge") this.input.dodgeJustPressed = true;
    if (action === "spirit") this.input.spiritJustPressed = true;
    if (action === "ultimate") this.input.ultimateJustPressed = true;
  }

  handleDialogueChoice(choice: DialogueChoice) {
    this.sound.play("ui");
    if (choice.action === "close") {
      this.dialogue = null;
      this.input.setActive(this.mode === "playing" && !this.uiBlocked);
    } else if (choice.action === "heal") {
      this.hp = this.maxHp;
      this.stamina = this.maxStamina;
      this.spirit = Math.min(this.maxSpirit, this.spirit + 30);
      this.sound.play("heal");
      this.effects?.burst(this.px, this.py + 1.2, this.pz, 0x4ade80, 20, 4, 0.8, 1.2);
      this.toast("Restored to full vitality!", "info");
      this.dialogue = null;
      this.input.setActive(true);
    } else if (choice.action === "storage") {
      this.dialogue = null;
      this.onOpenModal("storage");
    } else if (choice.action === "craft") {
      this.dialogue = null;
      this.onOpenModal("craft");
    } else if (choice.action === "quest" && choice.questId) {
      this.setActiveQuest(choice.questId);
      const def = QUEST_MAP[choice.questId];
      if (def) this.toast(`Quest accepted: ${def.title}`, "quest");
      this.dialogue = null;
      this.input.setActive(true);
    } else if (choice.action === "trade_buy_salve") {
      if (this.guanin >= 25) {
        this.guanin -= 25;
        this.addItem("bija_salve", 1);
        this.sound.play("loot");
        this.toast("Bought Bija Healing Salve", "loot");
      } else this.toast("Need 25 Guanín", "warn");
    } else if (choice.action === "trade_buy_arrows") {
      if (this.guanin >= 15) {
        this.guanin -= 15;
        this.addItem("arrow", 15);
        this.sound.play("loot");
        this.toast("Bought 15 Feathered Arrows", "loot");
      } else this.toast("Need 15 Guanín", "warn");
    } else if (choice.action === "trade_sell_relic") {
      const relic = this.backpack.find((b) => ITEMS[b.itemId]?.category === "relic" || ITEMS[b.itemId]?.rarity === "rare");
      if (relic) {
        const val = ITEMS[relic.itemId].value;
        this.removeItem(this.backpack, relic.itemId, 1);
        this.guanin += val;
        this.sound.play("loot");
        this.toast(`Sold ${ITEMS[relic.itemId].name} for +${val} Guanín`, "loot");
      } else this.toast("No rare relics in backpack to trade", "warn");
    } else if (choice.action === "blessing") {
      this.spirit = this.maxSpirit;
      this.buffKind = "ward";
      this.buffTimer = 45;
      this.sound.play("spirit");
      this.toast("Atabey's blessing fills your spirit!", "mythic");
      this.dialogue = null;
      this.input.setActive(true);
    } else if (choice.action === "lore" && this.dialogue) {
      const npc = this.npcs.find((n) => n.id === this.dialogue?.npcId);
      if (npc) {
        this.dialogue = {
          ...this.dialogue,
          text: npc.lore,
          choices: [{ id: "bye", label: "Thank you, elder.", action: "close" }],
        };
      }
    }
    this.emitHud();
  }

  // ---- Progression helpers ----
  private toast(text: string, kind: ToastNotice["kind"] = "info") {
    this.toasts.push({ id: this.nextToastId++, text, kind, at: performance.now() });
    if (this.toasts.length > 5) this.toasts.shift();
  }

  private addDamageNumber(wx: number, wy: number, wz: number, text: string, color: string, crit = false) {
    this.scratchV.set(wx, wy, wz).project(this.camera);
    if (this.scratchV.z > 1) return;
    const x = (this.scratchV.x * 0.5 + 0.5) * 100 + (Math.random() - 0.5) * 3;
    const y = (-this.scratchV.y * 0.5 + 0.5) * 100;
    this.damages.push({ id: this.nextDmgId++, x, y, text, color, crit, at: performance.now() });
    if (this.damages.length > 14) this.damages.shift();
  }

  private grantXp(amount: number) {
    this.xp += amount;
    let need = this.xpForNext();
    while (this.xp >= need) {
      this.xp -= need;
      this.level++;
      this.maxHp += 18;
      this.hp = this.maxHp;
      this.maxStamina += 8;
      this.stamina = this.maxStamina;
      this.sound.play("quest");
      this.effects?.spawnRing(this.px, this.py, this.pz, 0xfbbf24, 9, 0.85);
      this.toast(`Level ${this.level}! Vitality & power increased.`, "mythic");
      need = this.xpForNext();
    }
  }

  private xpForNext() {
    return 100 + (this.level - 1) * 75;
  }

  private advanceQuest(questId: string, delta = 1) {
    const q = this.quests.find((x) => x.questId === questId);
    if (!q || q.status === "completed") return;
    if (q.status === "available") q.status = "active";
    q.progress = Math.min(q.target, q.progress + delta);
    if (q.progress >= q.target) {
      q.status = "completed";
      const def = QUEST_MAP[questId];
      if (def) {
        this.grantXp(def.rewardXp);
        this.guanin += def.rewardGuanin;
        def.rewardItems?.forEach((ri) => this.addItem(ri.itemId, ri.qty));
        if (def.unlockWeapon && !this.unlockedWeapons.includes(def.unlockWeapon)) {
          this.unlockedWeapons.push(def.unlockWeapon);
          this.toast(`Unlocked weapon: ${WEAPONS[def.unlockWeapon].name}!`, "mythic");
        }
        this.sound.play("quest");
        this.toast(`Quest Complete: ${def.title} (+${def.rewardGuanin} Guanín)`, "quest");
        if (def.nextQuestId) {
          const nq = this.quests.find((x) => x.questId === def.nextQuestId);
          if (nq && nq.status === "available") nq.status = "active";
          this.activeQuestId = def.nextQuestId;
          const nd = QUEST_MAP[def.nextQuestId];
          if (nd) this.waypoint = { x: nd.targetPos.x, z: nd.targetPos.z, label: nd.title };
        }
      }
    }
  }

  private unlockCodex(id: string) {
    if (!this.discoveredCodex.has(id)) {
      this.discoveredCodex.add(id);
      this.toast(`Codex unlocked: ${id.replace(/_/g, " ").toUpperCase()}`, "info");
    }
  }

  // ---- Combat ----
  private performAttack() {
    const w = WEAPONS[this.equippedWeapon];
    if (this.atkCd > 0) return;
    if (this.stamina < w.staminaCost) {
      this.toast("Low stamina", "warn");
      return;
    }
    if (w.ammoItem && this.getQty(this.backpack, w.ammoItem) <= 0) {
      this.toast(`Out of ${ITEMS[w.ammoItem].name}! Craft more [I]`, "warn");
      this.atkCd = 0.35;
      return;
    }
    if (w.ammoItem) this.removeItem(this.backpack, w.ammoItem, 1);

    this.stamina -= w.staminaCost;
    this.atkCd = w.cooldown;
    this.atkAnim = 1;
    const tierMult = 1 + (this.weaponTiers[w.id] ?? 0) * 0.25;
    const buffMult = this.buffKind === "strength" ? 1.3 : 1;
    const dmg = w.damage * tierMult * buffMult * (1 + (this.level - 1) * 0.06);

    const aimYaw = this.camYaw;
    this.pyaw = aimYaw;
    const dirX = Math.sin(aimYaw);
    const dirZ = -Math.cos(aimYaw);

    if (w.id === "tidecall") {
      this.atkStyle = "cast";
      this.sound.play("tidecall");
      this.spawnProjectile(
        this.px + dirX * 0.9,
        this.py + 1.35,
        this.pz + dirZ * 0.9,
        dirX * 38,
        -Math.sin(this.camPitch - 0.14) * 18,
        dirZ * 38,
        0,
        0.95,
        dmg,
        true,
        0x2dd4bf,
        w.knockback,
        w.critChance,
        0.22
      );
      this.effects?.burst(this.px + dirX * 1.1, this.py + 1.35, this.pz + dirZ * 1.1, 0x2dd4bf, 6, 2.5, 0.28, 0);
    } else if (w.id === "bow") {
      this.atkStyle = "bow";
      this.sound.play("bow");
      this.spawnProjectile(
        this.px + dirX * 0.8,
        this.py + 1.45,
        this.pz + dirZ * 0.8,
        dirX * 52,
        2.8 - Math.sin(this.camPitch - 0.14) * 24,
        dirZ * 52,
        -11,
        1.4,
        dmg,
        true,
        0xfde047,
        w.knockback,
        w.critChance,
        0.12
      );
    } else if (w.id === "arquebus") {
      this.atkStyle = "gun";
      this.sound.play("arquebus");
      this.shake = Math.max(this.shake, 0.35);
      this.spawnProjectile(
        this.px + dirX * 1.2,
        this.py + 1.4,
        this.pz + dirZ * 1.2,
        dirX * 85,
        -Math.sin(this.camPitch - 0.14) * 32,
        dirZ * 85,
        -2,
        0.85,
        dmg,
        true,
        0xfb923c,
        w.knockback,
        w.critChance,
        0.16
      );
      this.effects?.burst(this.px + dirX * 1.4, this.py + 1.4, this.pz + dirZ * 1.4, 0xe2e8f0, 18, 5.5, 0.6, 1.5);
    } else {
      // Melee cleave (macana, azagaya, dagger, cutlass)
      this.atkStyle = w.id === "azagaya" ? "thrust" : "slash";
      this.sound.play(w.id === "macana" ? "macana" : w.id === "azagaya" ? "spear" : w.id === "dagger" ? "dagger" : "cutlass");
      // Slight forward lunge
      this.pvx += dirX * (w.id === "azagaya" ? 6.5 : 3.5);
      this.pvz += dirZ * (w.id === "azagaya" ? 6.5 : 3.5);
      this.effects?.burst(
        this.px + dirX * (w.range * 0.55),
        this.py + 1.15,
        this.pz + dirZ * (w.range * 0.55),
        new T.Color(w.color).getHex(),
        8,
        4.2,
        0.25,
        -2
      );
      const cone = w.id === "azagaya" ? 0.55 : 1.15;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d = dist2D(this.px, this.pz, e.x, e.z);
        if (d > w.range + (e.isBoss ? 1.4 : 0.6)) continue;
        const ang = Math.atan2(e.x - this.px, this.pz - e.z);
        if (Math.abs(angleDelta(aimYaw, ang)) > cone) continue;
        this.damageEnemy(e, dmg, w.knockback, w.critChance, dirX, dirZ);
      }
    }
  }

  private performSurge() {
    if (this.surgeCd > 0) return;
    this.surgeCd = 6.5;
    this.shieldTimer = 4.0;
    this.sound.play("surge");
    this.shake = Math.max(this.shake, 0.28);
    this.effects?.spawnRing(this.px, this.py, this.pz, 0x2dd4bf, 13, 0.7);
    this.effects?.spawnRing(this.px, this.py + 0.1, this.pz, 0xfbbf24, 9, 0.55);
    this.effects?.burst(this.px, this.py + 1.0, this.pz, 0x5eead4, 28, 8, 0.65, -4);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = dist2D(this.px, this.pz, e.x, e.z);
      if (d < 12.5) {
        const nx = (e.x - this.px) / Math.max(0.1, d);
        const nz = (e.z - this.pz) / Math.max(0.1, d);
        this.damageEnemy(e, 48 + this.level * 6, 16, 0.2, nx, nz);
      }
    }
  }

  private performUltimate() {
    if (this.spirit < this.maxSpirit) {
      this.toast(`Hurakán requires full Spirit (${Math.round(this.spirit)}/${this.maxSpirit})`, "warn");
      return;
    }
    this.spirit = 0;
    this.shieldTimer = 5.0;
    this.sound.play("hurakan");
    this.shake = 0.6;
    this.effects?.triggerVortex(this.px, this.py, this.pz);
    this.effects?.spawnRing(this.px, this.py, this.pz, 0x2dd4bf, 22, 1.0);
    this.effects?.burst(this.px, this.py + 2, this.pz, 0x38bdf8, 48, 12, 1.0, 2);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = dist2D(this.px, this.pz, e.x, e.z);
      if (d < 22) {
        const nx = (e.x - this.px) / Math.max(0.1, d);
        const nz = (e.z - this.pz) / Math.max(0.1, d);
        this.damageEnemy(e, 140 + this.level * 18, 22, 0.35, nx, nz);
      }
    }
    this.toast("HURAKÁN CALL unleashed!", "mythic");
  }

  private spawnProjectile(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    gravity: number,
    life: number,
    damage: number,
    fromPlayer: boolean,
    color: number,
    knockback: number,
    critChance: number,
    radius: number
  ) {
    const mesh = new T.Mesh(
      new T.SphereGeometry(radius, 8, 8),
      new T.MeshBasicMaterial({ color })
    );
    mesh.position.set(x, y, z);
    this.entityGroup.add(mesh);
    this.projectiles.push({ mesh, x, y, z, vx, vy, vz, gravity, life, damage, fromPlayer, color, knockback, critChance });
  }

  private damageEnemy(e: EnemyEntity, baseDmg: number, kb: number, critChance: number, dirX: number, dirZ: number) {
    if (!e.alive) return;
    const crit = Math.random() < critChance;
    const dmg = Math.round(baseDmg * (crit ? 1.75 : 1) * (0.92 + Math.random() * 0.16));
    e.hp -= dmg;
    e.hurtAnim = 1;
    const kbScale = e.isBoss ? 0.25 : 1;
    e.vx += dirX * kb * kbScale;
    e.vz += dirZ * kb * kbScale;
    this.spirit = Math.min(this.maxSpirit, this.spirit + (crit ? 7 : 4));
    this.hitMarker = performance.now();
    this.sound.play(crit ? "crit" : "hit");
    this.effects?.burst(e.x, e.y + 1.2, e.z, crit ? 0xfbbf24 : 0x5eead4, crit ? 14 : 8, 5, 0.35, -6);
    this.addDamageNumber(e.x, e.y + 2.2, e.z, crit ? `${dmg}!` : `${dmg}`, crit ? "#fde047" : "#f8fafc", crit);

    if (e.hp <= 0) {
      e.alive = false;
      e.deadTimer = 0.01;
      this.stats.enemiesDefeated++;
      const xpGain = e.isBoss ? 180 : e.archetype === "heavy" || e.archetype === "maboya" ? 55 : 30;
      const goldGain = e.isBoss ? 95 : 10 + Math.floor(Math.random() * 14);
      this.grantXp(xpGain);
      this.guanin += goldGain;
      this.effects?.burst(e.x, e.y + 1.2, e.z, e.isBoss ? 0xfbbf24 : 0xef4444, e.isBoss ? 38 : 16, 7, 0.75, -4);

      // Loot drops
      if (e.archetype === "maboya") {
        this.addItem("obsidian_heart", 1);
        this.unlockCodex("maboya");
        this.toast("Looted Obsidian Heart!", "mythic");
      } else if (e.archetype === "marksman" && Math.random() < 0.65) {
        this.addItem("black_powder", 1);
      } else if (Math.random() < 0.45) {
        const drops = ["flint_shard", "guava", "arrow", "casabe"];
        const pick = drops[Math.floor(Math.random() * drops.length)];
        this.addItem(pick, pick === "arrow" ? 6 : 1);
      }

      if (e.islandId === "aroa_yara") this.advanceQuest("main_dawn", 1);

      if (e.isBoss) {
        this.defeatedBosses.add(e.id);
        this.stats.bossesSlain++;
        this.toast(`${e.name} defeated! (+${goldGain} Guanín)`, "mythic");
        if (e.id === "boss_morales") this.advanceQuest("main_maruva", 1);
        if (e.id === "boss_salgado") this.advanceQuest("main_cayama", 1);
        if (e.id === "boss_toribio") this.advanceQuest("main_itana", 1);
        if (e.id === "boss_herrera") this.advanceQuest("main_itabo", 1);
        if (e.id === "boss_guabancex") {
          this.unlockCodex("guabancex");
          this.advanceQuest("mythic_coabey", 1);
        }
        if (e.id === "boss_valderrama") {
          this.unlockCodex("valderrama");
          this.advanceQuest("main_citadel", 1);
          this.victory = true;
          this.sound.play("victory");
          this.setMode("victory");
        }
      }

      // Check island liberation
      const isl = ISLAND_MAP[e.islandId];
      if (isl?.canLiberate && !this.liberatedIslands.has(isl.id)) {
        const remaining = this.enemies.filter((x) => x.islandId === isl.id && x.alive).length;
        if (remaining === 0) {
          this.liberatedIslands.add(isl.id);
          this.sound.play("victory");
          this.regionBanner = { title: `${isl.name.toUpperCase()} LIBERATED`, subtitle: "Fast travel unlocked", at: performance.now() };
          this.toast(`${isl.name} is free!`, "quest");
        }
      }
    }
  }

  private damagePlayer(amount: number) {
    if (this.dodgeTimer > 0.05 || this.mode !== "playing") return;
    let dmg = amount;
    if (this.shieldTimer > 0) dmg *= 0.25;
    if (this.buffKind === "ward") dmg *= 0.65;
    this.hp = Math.max(0, this.hp - dmg);
    this.hurtFlash = 0.85;
    this.shake = Math.max(this.shake, 0.22);
    this.sound.play("hurt");
    if (this.hp <= 0) {
      this.setMode("defeat");
    }
  }

  // ---- Main Simulation Loop ----
  private loop = (now: number) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (now - this.lastNow) / 1000;
    this.lastNow = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    // FPS telemetry + gentle adaptive Auto scaling targeting silky 60–160 FPS
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.liveFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.liveMs = Number(((this.fpsAccum / this.fpsFrames) * 1000).toFixed(1));
      if (this.settings.quality === "auto" && this.mode === "playing") {
        const maxDpr = window.devicePixelRatio || 1;
        if (this.liveFps < 42 && this.adaptiveDpr > 0.72) {
          this.adaptiveDpr = Math.max(0.7, this.adaptiveDpr - 0.1);
          this.renderer.setPixelRatio(this.adaptiveDpr);
          this.skySea?.setReflection(false);
          this.useComposer = false;
          this.effectiveQuality = "Auto · Fast";
        } else if (this.liveFps > 95 && this.adaptiveDpr < Math.min(1.5, maxDpr)) {
          this.adaptiveDpr = Math.min(1.5, maxDpr, this.adaptiveDpr + 0.1);
          this.renderer.setPixelRatio(this.adaptiveDpr);
          this.skySea?.setReflection(true);
          this.useComposer = this.settings.bloom;
          this.effectiveQuality = "Auto · Ultra";
        }
      }
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.mode !== "paused") {
      this.simTime += dt;
      if (this.settings.autoTimeCycle && this.mode === "playing") {
        this.timeOfDay = (this.timeOfDay + dt * 0.035) % 24;
      }
      if (this.mode === "playing") {
        this.stats.playSeconds += dt;
        this.updatePlayer(dt);
        this.updateEnemies(dt);
        this.updateNpcs(dt);
        this.updateProjectiles(dt);
        this.updateInteractions();
      }
      this.updateVessels(dt);
      this.updateSpiritsAndShrines(dt);
      this.updateWildlife(dt);
      this.updateCamera(dt);
      this.updateEnvironment(dt);
    }

    this.input.consume();

    if (this.useComposer && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.055) {
      this.hudTimer = 0;
      this.emitHud();
    }
  };

  private updatePlayer(dt: number) {
    const inp = this.input;
    const sens = (0.0012 + (this.settings.sensitivity / 100) * 0.0032);
    this.camYaw += inp.lookDx * sens;
    this.camPitch = clamp(
      this.camPitch + inp.lookDy * sens * (this.settings.invertY ? -1 : 1),
      -0.35,
      1.05
    );
    // Arrow keys also rotate camera
    if (inp.keys.has("ArrowLeft")) this.camYaw -= dt * 2.1;
    if (inp.keys.has("ArrowRight")) this.camYaw += dt * 2.1;
    if (inp.keys.has("ArrowUp")) this.camPitch = clamp(this.camPitch - dt * 1.4, -0.35, 1.05);
    if (inp.keys.has("ArrowDown")) this.camPitch = clamp(this.camPitch + dt * 1.4, -0.35, 1.05);

    if (inp.viewJustPressed) this.firstPerson = !this.firstPerson;
    if (inp.spiritJustPressed) {
      this.spiritVision = !this.spiritVision;
      this.sound.play("spirit");
      this.toast(this.spiritVision ? "Spirit Vision awakened" : "Spirit Vision closed", "mythic");
    }
    if (inp.healJustPressed) {
      const food = ["bija_salve", "roasted_boar", "casabe", "guava", "coconut"].find(
        (id) => this.getQty(this.backpack, id) > 0
      );
      if (food) this.useItem(food);
      else this.toast("No healing items in backpack", "warn");
    }

    // Weapon switching
    if (inp.weaponSlotJustPressed !== null) {
      const wid = WEAPON_ORDER[inp.weaponSlotJustPressed];
      if (wid && this.unlockedWeapons.includes(wid)) this.equipWeapon(wid);
    } else if (inp.wheelDelta !== 0) {
      const idx = this.unlockedWeapons.indexOf(this.equippedWeapon);
      const next = (idx + (inp.wheelDelta > 0 ? 1 : -1) + this.unlockedWeapons.length) % this.unlockedWeapons.length;
      this.equipWeapon(this.unlockedWeapons[next]);
    }

    // Cooldowns & regeneration
    this.atkCd = Math.max(0, this.atkCd - dt);
    this.atkAnim = Math.max(0, this.atkAnim - dt * 3.2);
    this.surgeCd = Math.max(0, this.surgeCd - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
    this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.2);
    this.shake = Math.max(0, this.shake - dt * 1.8);
    if (this.buffTimer > 0) {
      this.buffTimer -= dt;
      if (this.buffTimer <= 0) this.buffKind = null;
    }
    this.spirit = Math.min(this.maxSpirit, this.spirit + dt * 1.2);

    // Movement input
    let mx = inp.touchMoveX;
    let mz = inp.touchMoveY;
    if (inp.keys.has("KeyW")) mz -= 1;
    if (inp.keys.has("KeyS")) mz += 1;
    if (inp.keys.has("KeyA")) mx -= 1;
    if (inp.keys.has("KeyD")) mx += 1;
    const mLen = Math.hypot(mx, mz);
    if (mLen > 1) {
      mx /= mLen;
      mz /= mLen;
    }
    const sprinting = (inp.keys.has("ShiftLeft") || inp.keys.has("ShiftRight")) && this.stamina > 4 && mLen > 0.1;

    // Sailing mode!
    if (this.aboardIdx >= 0 && this.vessels[this.aboardIdx]) {
      const b = this.vessels[this.aboardIdx];
      const maxSpd =
        b.kind === "galleon" ? 20 : b.kind === "caravel" ? 22 : b.kind === "launch" ? 17 : 15;
      const accel = sprinting ? maxSpd * 1.35 : maxSpd;
      const turnRate = b.kind === "galleon" ? 1.05 : b.kind === "caravel" ? 1.25 : 1.9;
      b.yaw += mx * turnRate * dt;
      const targetSpd = -mz * accel;
      b.speed = lerp(b.speed, targetSpd, clamp(dt * 2.4, 0, 1));
      const nx = clamp(b.x + Math.sin(b.yaw) * b.speed * dt, -WORLD_HALF + 20, WORLD_HALF - 20);
      const nz = clamp(b.z - Math.cos(b.yaw) * b.speed * dt, -WORLD_HALF + 20, WORLD_HALF - 20);
      const draft = b.kind === "galleon" || b.kind === "caravel" ? -1.4 : -0.35;
      if (getHeight(nx, nz) < draft) {
        this.stats.distanceTraveled += Math.hypot(nx - b.x, nz - b.z);
        b.x = nx;
        b.z = nz;
      } else {
        b.speed *= -0.2;
      }
      this.px = b.x;
      this.pz = b.z;
      this.py = b.mesh.position.y + (b.kind === "galleon" ? 2.6 : b.kind === "caravel" ? 1.9 : 0.45);
      this.pyaw = b.yaw;
      this.swimming = false;
      this.stamina = Math.min(this.maxStamina, this.stamina + dt * 24);
      if (inp.attackHeld || inp.attackJustPressed) this.performAttack();
      if (inp.surgeJustPressed) this.performSurge();
      if (this.playerActor) {
        this.playerActor.root.position.set(this.px, this.py, this.pz);
        this.playerActor.root.rotation.y = -this.pyaw;
        this.playerActor.pose(dt, this.simTime, Math.abs(b.speed) * 0.25, {
          boat: true,
          rowing: Math.sin(this.simTime * 5) * clamp(Math.abs(b.speed) / 8, 0, 1),
          attack: this.atkAnim,
          attackStyle: this.atkStyle,
          shield: this.shieldTimer > 0,
        });
      }
      return;
    }

    // On-foot / swimming
    const floor = getHeight(this.px, this.pz);
    this.swimming = floor < -0.55 && this.py <= 0.15;

    if (inp.dodgeJustPressed && this.dodgeCd <= 0 && !this.swimming && this.stamina >= 22) {
      this.stamina -= 22;
      this.dodgeCd = 0.9;
      this.dodgeTimer = 0.34;
      const dyaw = mLen > 0.1 ? this.camYaw + Math.atan2(mx, -mz) : this.pyaw;
      this.pvx = Math.sin(dyaw) * 18;
      this.pvz = -Math.cos(dyaw) * 18;
      this.pyaw = dyaw;
      this.sound.play("dodge");
      this.effects?.burst(this.px, this.py + 0.3, this.pz, 0xe7d3b0, 10, 3.5, 0.35, -3);
    }

    const baseSpd = this.swimming ? 6.2 : 8.2;
    const haste = this.buffKind === "haste" ? 1.25 : 1;
    const moveSpd = baseSpd * (sprinting ? 1.62 : 1) * haste;
    if (sprinting) this.stamina = Math.max(0, this.stamina - dt * 19);
    else this.stamina = Math.min(this.maxStamina, this.stamina + dt * 26);

    if (this.dodgeTimer <= 0) {
      if (mLen > 0.05) {
        const moveYaw = this.camYaw + Math.atan2(mx, -mz);
        const tx = Math.sin(moveYaw) * moveSpd * mLen;
        const tz = -Math.cos(moveYaw) * moveSpd * mLen;
        this.pvx = lerp(this.pvx, tx, clamp(dt * 12, 0, 1));
        this.pvz = lerp(this.pvz, tz, clamp(dt * 12, 0, 1));
        this.pyaw += angleDelta(this.pyaw, moveYaw) * clamp(dt * 12, 0, 1);
      } else {
        this.pvx = lerp(this.pvx, 0, clamp(dt * 11, 0, 1));
        this.pvz = lerp(this.pvz, 0, clamp(dt * 11, 0, 1));
      }
    }

    const oldX = this.px;
    const oldZ = this.pz;
    this.px = clamp(this.px + this.pvx * dt, -WORLD_HALF + 10, WORLD_HALF - 10);
    this.pz = clamp(this.pz + this.pvz * dt, -WORLD_HALF + 10, WORLD_HALF - 10);

    // Resolve building/wall colliders
    if (this.world) {
      for (let i = 0; i < this.world.colliders.length; i++) {
        const c = this.world.colliders[i];
        const dx = this.px - c.x;
        const dz = this.pz - c.z;
        const minR = c.r + 0.55;
        const d2 = dx * dx + dz * dz;
        if (d2 < minR * minR && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          this.px = c.x + (dx / d) * minR;
          this.pz = c.z + (dz / d) * minR;
        }
      }
    }

    this.stats.distanceTraveled += Math.hypot(this.px - oldX, this.pz - oldZ);

    const newFloor = getHeight(this.px, this.pz);
    const groundY = this.swimming ? -0.35 + Math.sin(this.simTime * 2.5) * 0.08 : newFloor;
    if (inp.jumpJustPressed && (this.grounded || this.swimming)) {
      this.pvy = 9.2;
      this.grounded = false;
      this.sound.play(this.swimming ? "splash" : "jump");
    }
    this.pvy -= 24 * dt;
    this.py += this.pvy * dt;
    if (this.py <= groundY) {
      this.py = groundY;
      this.pvy = 0;
      this.grounded = true;
    }

    const spd = Math.hypot(this.pvx, this.pvz);
    if (spd > 2 && this.grounded) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = sprinting ? 0.26 : 0.38;
        this.sound.play(this.swimming ? "splash" : "step");
      }
    }

    // Combat actions
    if (inp.attackHeld || inp.attackJustPressed) this.performAttack();
    if (inp.surgeJustPressed) this.performSurge();
    if (inp.ultimateJustPressed) this.performUltimate();

    // Update hero rig
    if (this.playerActor) {
      this.playerActor.root.visible = !this.firstPerson;
      this.playerActor.root.position.set(this.px, this.py, this.pz);
      this.playerActor.root.rotation.y = -this.pyaw;
      this.playerActor.pose(dt, this.simTime, spd, {
        swim: this.swimming,
        jump: !this.grounded && !this.swimming,
        dodge: this.dodgeTimer > 0 ? 1 - this.dodgeTimer / 0.34 : 0,
        attack: this.atkAnim,
        attackStyle: this.atkStyle,
        hurt: this.hurtFlash,
        shield: this.shieldTimer > 0,
      });
    }

    // Region discovery banner + codex
    const reg = findRegion(this.px, this.pz);
    const regId = reg?.id ?? "open_sea";
    if (regId !== this.currentRegionId) {
      this.currentRegionId = regId;
      if (reg) {
        this.regionBanner = { title: reg.name.toUpperCase(), subtitle: reg.subtitle, at: performance.now() };
        this.unlockCodex(reg.id);
      }
    }
  }

  private updateEnemies(dt: number) {
    let aggroCount = 0;
    for (const e of this.enemies) {
      if (!e.alive) {
        if (e.deadTimer > 0 && e.deadTimer < 1.2) {
          e.deadTimer += dt;
          e.actor?.pose(dt, this.simTime, 0, { dead: clamp(e.deadTimer, 0, 1) });
          if (e.customMesh) e.customMesh.scale.setScalar(Math.max(0.01, 1 - e.deadTimer));
          if (e.deadTimer >= 1.2) {
            if (e.actor) e.actor.root.visible = false;
            if (e.customMesh) e.customMesh.visible = false;
          }
        }
        continue;
      }

      const dPlayer = dist2D(e.x, e.z, this.px, this.pz);
      // Throttle far-away AI for 160 FPS
      if (dPlayer > 140) continue;

      e.hurtAnim = Math.max(0, e.hurtAnim - dt * 3.5);
      e.atkAnim = Math.max(0, e.atkAnim - dt * 2.8);
      e.cooldown = Math.max(0, e.cooldown - dt);

      const aggroR = e.isBoss ? 44 : 28;
      let moveSpd = 0;
      if (dPlayer < aggroR && this.aboardIdx < 0) {
        aggroCount++;
        const toYaw = Math.atan2(this.px - e.x, e.z - this.pz);
        e.yaw += angleDelta(e.yaw, toYaw) * clamp(dt * 6, 0, 1);
        if (dPlayer > e.range * 0.85) {
          e.vx = lerp(e.vx, Math.sin(e.yaw) * e.speed, dt * 5);
          e.vz = lerp(e.vz, -Math.cos(e.yaw) * e.speed, dt * 5);
          moveSpd = e.speed;
        } else {
          e.vx *= 0.82;
          e.vz *= 0.82;
          if (e.cooldown <= 0) {
            e.cooldown = e.archetype === "marksman" ? 2.4 : e.archetype === "inquisitor" ? 1.8 : e.isBoss ? 1.15 : 1.45;
            e.atkAnim = 1;
            if (e.range > 10) {
              const dx = (this.px - e.x) / Math.max(0.1, dPlayer);
              const dz = (this.pz - e.z) / Math.max(0.1, dPlayer);
              const col = e.archetype === "serpent" ? 0x38bdf8 : e.archetype === "inquisitor" ? 0xa855f7 : 0xf97316;
              this.spawnProjectile(e.x, e.y + 1.5, e.z, dx * 28, 0.4, dz * 28, 0, 1.8, e.damage, false, col, 4, 0, 0.22);
            } else if (dPlayer < e.range + 0.8) {
              this.damagePlayer(e.damage);
              if (e.archetype === "governor") {
                this.effects?.spawnRing(e.x, e.y, e.z, 0xef4444, 6, 0.4);
              }
            }
          }
        }
      } else {
        // Gentle patrol around home
        const dHome = dist2D(e.x, e.z, e.homeX, e.homeZ);
        if (dHome > 6) {
          const hy = Math.atan2(e.homeX - e.x, e.z - e.homeZ);
          e.yaw += angleDelta(e.yaw, hy) * dt * 3;
          e.vx = lerp(e.vx, Math.sin(e.yaw) * 1.8, dt * 4);
          e.vz = lerp(e.vz, -Math.cos(e.yaw) * 1.8, dt * 4);
          moveSpd = 1.8;
        } else {
          e.vx *= 0.85;
          e.vz *= 0.85;
        }
      }

      const nx = e.x + e.vx * dt;
      const nz = e.z + e.vz * dt;
      const nh = getHeight(nx, nz);
      if (nh > -0.25 || e.archetype === "serpent") {
        e.x = nx;
        e.z = nz;
        e.y = Math.max(0, nh);
      } else {
        e.vx *= -0.3;
        e.vz *= -0.3;
      }

      if (e.actor) {
        e.actor.root.position.set(e.x, e.y, e.z);
        e.actor.root.rotation.y = -e.yaw;
        e.actor.pose(dt, this.simTime, moveSpd, {
          attack: e.atkAnim,
          attackStyle: e.range > 10 ? "gun" : "slash",
          hurt: e.hurtAnim,
        });
      } else if (e.customMesh) {
        e.customMesh.position.set(e.x, e.y + (e.archetype === "serpent" ? 2.5 + Math.sin(this.simTime * 2) * 0.8 : 0), e.z);
        e.customMesh.rotation.y = -e.yaw;
        if (e.serpentSegs) {
          for (let i = 0; i < e.serpentSegs.length; i++) {
            const seg = e.serpentSegs[i];
            seg.position.x = Math.sin(this.simTime * 3.2 - i * 0.55) * (0.6 + i * 0.14);
            seg.position.y = 2.8 + Math.cos(this.simTime * 2.4 - i * 0.45) * 0.9;
          }
        }
      }
    }
    this.alertLevel = aggroCount === 0 ? 0 : aggroCount <= 2 ? 1 : aggroCount <= 4 ? 2 : 3;
    this.sound.setCombat(this.alertLevel / 3);
  }

  private updateNpcs(dt: number) {
    for (const n of this.npcs) {
      const dp = dist2D(n.x, n.z, this.px, this.pz);
      if (dp > 110) continue;
      n.atkCd = Math.max(0, n.atkCd - dt);
      n.atkAnim = Math.max(0, n.atkAnim - dt * 3);
      let spd = 0;

      // Allied defenders actively help fight nearby invaders!
      if (n.kind === "defender") {
        const foe = this.enemies.find((e) => e.alive && dist2D(n.x, n.z, e.x, e.z) < 22);
        if (foe) {
          const d = dist2D(n.x, n.z, foe.x, foe.z);
          n.yaw = Math.atan2(foe.x - n.x, n.z - foe.z);
          if (d > 2.6) {
            n.x += Math.sin(n.yaw) * 4.2 * dt;
            n.z -= Math.cos(n.yaw) * 4.2 * dt;
            spd = 4.2;
          } else if (n.atkCd <= 0) {
            n.atkCd = 1.4;
            n.atkAnim = 1;
            this.damageEnemy(foe, 14, 2, 0.08, Math.sin(n.yaw), -Math.cos(n.yaw));
          }
        }
      } else if (n.kind === "villager") {
        n.wanderTimer -= dt;
        if (n.wanderTimer <= 0) {
          n.wanderTimer = 3 + Math.random() * 4;
          n.wanderAngle = Math.random() * Math.PI * 2;
        }
        const tx = n.homeX + Math.cos(n.wanderAngle) * 5;
        const tz = n.homeZ + Math.sin(n.wanderAngle) * 5;
        const d = dist2D(n.x, n.z, tx, tz);
        if (d > 0.8) {
          n.yaw = Math.atan2(tx - n.x, n.z - tz);
          n.x += Math.sin(n.yaw) * 1.4 * dt;
          n.z -= Math.cos(n.yaw) * 1.4 * dt;
          spd = 1.4;
        }
      } else if (dp < 6) {
        // Named NPC turns to face the player
        const toP = Math.atan2(this.px - n.x, n.z - this.pz);
        n.yaw += angleDelta(n.yaw, toP) * dt * 4;
      }

      n.y = Math.max(0.2, getHeight(n.x, n.z));
      n.actor.root.position.set(n.x, n.y, n.z);
      n.actor.root.rotation.y = -n.yaw;
      n.actor.pose(dt, this.simTime, spd, { attack: n.atkAnim, attackStyle: "thrust" });
    }
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);

      let hit = p.life <= 0 || p.y < getHeight(p.x, p.z) - 0.1;
      if (!hit && p.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const r = e.isBoss ? 2.4 : 1.15;
          if (Math.hypot(p.x - e.x, p.z - e.z) < r && Math.abs(p.y - (e.y + 1.3)) < (e.archetype === "serpent" ? 5 : 2.1)) {
            const len = Math.hypot(p.vx, p.vz) || 1;
            this.damageEnemy(e, p.damage, p.knockback, p.critChance, p.vx / len, p.vz / len);
            hit = true;
            break;
          }
        }
      } else if (!hit && !p.fromPlayer) {
        if (Math.hypot(p.x - this.px, p.z - this.pz) < 1.0 && Math.abs(p.y - (this.py + 1.1)) < 1.6) {
          this.damagePlayer(p.damage);
          hit = true;
        }
      }

      if (hit) {
        this.effects?.burst(p.x, p.y, p.z, p.color, 6, 3.2, 0.25, -4);
        this.entityGroup.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as T.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateVessels(dt: number) {
    for (let i = 0; i < this.vessels.length; i++) {
      const v = this.vessels[i];
      const bob = Math.sin(this.simTime * 1.6 + v.bobPhase) * (v.kind === "galleon" ? 0.18 : 0.1);
      v.mesh.position.set(v.x, bob, v.z);
      v.mesh.rotation.y = -v.yaw;
      v.mesh.rotation.z = Math.sin(this.simTime * 1.3 + v.bobPhase) * 0.035;
      if (i !== this.aboardIdx) v.speed *= Math.max(0, 1 - dt * 1.5);
    }
  }

  private updateSpiritsAndShrines(dt: number) {
    if (this.world) {
      for (const sh of this.world.shrines) {
        sh.crystal.rotation.y += dt * 1.4;
        sh.crystal.position.y = 3.85 + Math.sin(this.simTime * 2.2) * 0.22;
        const bMat = sh.beacon.material as T.MeshBasicMaterial;
        const awake = this.awakenedShrines.has(sh.id);
        bMat.color.setHex(awake ? 0x2dd4bf : 0xfbbf24);
        bMat.opacity = this.spiritVision ? 0.42 : awake ? 0.08 : 0.16;
      }
      if (this.world.lavaMesh) {
        const lm = this.world.lavaMesh.material as T.MeshBasicMaterial;
        lm.color.setHSL(0.05 + Math.sin(this.simTime * 1.8) * 0.02, 0.95, 0.52);
      }
    }
    for (const s of this.spirits) {
      if (s.communed) continue;
      s.mesh.position.y = s.y + 0.4 + Math.sin(this.simTime * 2.0 + s.phase) * 0.35;
      s.mesh.rotation.y += dt * 0.9;
      s.mesh.scale.setScalar(this.spiritVision ? 1.35 : 0.95);
    }
  }

  private updateWildlife(dt: number) {
    for (const w of this.wildlife) {
      if (Math.abs(w.cx - this.px) > 260 || Math.abs(w.cz - this.pz) > 260) continue;
      w.angle += w.speed * dt;
      const x = w.cx + Math.cos(w.angle) * w.radius;
      const z = w.cz + Math.sin(w.angle) * w.radius;
      const yaw = -w.angle;
      if (w.kind === "bird") {
        w.group.position.set(x, w.baseY + Math.sin(this.simTime * 1.5 + w.phase) * 2, z);
        w.group.rotation.y = yaw;
        const flap = Math.sin(this.simTime * 8.5 + w.phase) * 0.55;
        if (w.wingL) w.wingL.rotation.z = flap;
        if (w.wingR) w.wingR.rotation.z = -flap;
      } else if (w.kind === "dolphin") {
        const leap = Math.max(-0.6, Math.sin(this.simTime * 2.1 + w.phase) * 1.8);
        w.group.position.set(x, leap, z);
        w.group.rotation.y = yaw;
        w.group.rotation.x = -Math.cos(this.simTime * 2.1 + w.phase) * 0.45;
      } else if (w.kind === "turtle" || w.kind === "giant_turtle") {
        w.group.position.set(x, w.baseY + Math.sin(this.simTime * 1.2 + w.phase) * 0.12, z);
        w.group.rotation.y = yaw;
        if (w.kind === "giant_turtle" && dist2D(x, z, this.px, this.pz) < 9 && this.hp < this.maxHp) {
          this.hp = Math.min(this.maxHp, this.hp + dt * 18);
          this.spirit = Math.min(this.maxSpirit, this.spirit + dt * 12);
        }
      } else {
        const y = getHeight(x, z);
        if (y > 0.8) {
          w.group.position.set(x, y, z);
          w.group.rotation.y = yaw;
        }
      }
    }
  }

  private updateInteractions() {
    this.currentPrompt = null;
    if (!this.world) return;

    if (this.aboardIdx >= 0) {
      this.currentPrompt = {
        key: "E",
        text: "Disembark vessel",
        kind: "boat",
        run: () => {
          const b = this.vessels[this.aboardIdx];
          this.aboardIdx = -1;
          this.px = b.x + Math.cos(b.yaw) * 3.2;
          this.pz = b.z + Math.sin(b.yaw) * 3.2;
          this.py = Math.max(0.2, getHeight(this.px, this.pz) + 0.5);
          this.sound.play("splash");
        },
      };
    } else {
      // Check nearest interactable
      let bestD = 999;
      const setBest = (d: number, maxD: number, p: { key: string; text: string; kind: string; run: () => void }) => {
        if (d < maxD && d < bestD) {
          bestD = d;
          this.currentPrompt = p;
        }
      };

      for (const sh of this.world.shrines) {
        const d = dist2D(this.px, this.pz, sh.x, sh.z);
        if (!this.awakenedShrines.has(sh.id)) {
          setBest(d, 5.2, {
            key: "E",
            text: `Awaken ${sh.name} Zemí`,
            kind: "shrine",
            run: () => {
              this.awakenedShrines.add(sh.id);
              const mat = sh.crystal.material as T.MeshStandardMaterial;
              mat.color.setHex(0x2dd4bf);
              mat.emissive.setHex(0x14b8a6);
              mat.emissiveIntensity = 2.2;
              this.maxHp += 25;
              this.hp = this.maxHp;
              this.spirit = this.maxSpirit;
              this.sound.play("shrine");
              this.effects?.spawnRing(sh.x, sh.y, sh.z, 0x2dd4bf, 16, 1.1);
              this.effects?.burst(sh.x, sh.y + 3, sh.z, 0xfde68a, 32, 6, 1.1, 1);
              this.unlockCodex("zemi");
              this.toast(`${sh.name} awakened! +25 Max HP`, "mythic");
              if (sh.islandId === "aroa_yara") this.advanceQuest("main_sungate", 1);
            },
          });
        }
      }

      for (const v of this.world.vaults) {
        setBest(dist2D(this.px, this.pz, v.x, v.z), 4.5, {
          key: "E",
          text: "Open Barbacoa Storage Vault",
          kind: "vault",
          run: () => this.onOpenModal("storage"),
        });
      }

      for (const ch of this.world.chests) {
        if (ch.opened) continue;
        setBest(dist2D(this.px, this.pz, ch.x, ch.z), 3.6, {
          key: "E",
          text: `Open ${ch.tier} chest`,
          kind: "chest",
          run: () => {
            ch.opened = true;
            ch.lid.rotation.x = -1.45;
            this.markers.set(ch.key, "chest");
            this.stats.chestsOpened++;
            const gold = ch.tier === "mythic" ? 120 : ch.tier === "rare" ? 55 : 28;
            this.guanin += gold;
            if (ch.tier === "mythic") {
              this.addItem("guanin_relic", 2);
              this.addItem("cohoba_elixir", 1);
              if (!this.unlockedWeapons.includes("arquebus")) {
                this.unlockedWeapons.push("arquebus");
                this.addItem("powder_shot", 12);
                this.toast("Found Matchlock Arquebus!", "mythic");
              }
            } else if (ch.tier === "rare") {
              this.addItem("guanin_relic", 1);
              this.addItem("sea_pearl", 1);
              this.addItem("bija_salve", 1);
            } else {
              this.addItem("casabe", 2);
              this.addItem("arrow", 10);
              this.addItem("macaw_feather", 1);
            }
            this.sound.play("loot");
            this.effects?.burst(ch.x, ch.y + 0.8, ch.z, 0xfbbf24, 18, 4.5, 0.7, -3);
            this.toast(`Chest opened! +${gold} Guanín & supplies`, "loot");
            this.advanceQuest("side_chests", 1);
          },
        });
      }

      for (const f of this.world.forages) {
        if (f.collected) continue;
        setBest(dist2D(this.px, this.pz, f.x, f.z), 3.2, {
          key: "E",
          text: `Harvest ${ITEMS[f.itemId]?.name ?? "plant"}`,
          kind: "forage",
          run: () => {
            f.collected = true;
            f.mesh.scale.setScalar(0.55);
            this.markers.set(f.key, "forage");
            this.addItem(f.itemId, 2);
            this.sound.play("loot");
            this.toast(`Harvested ${ITEMS[f.itemId].name} ×2`, "loot");
            this.advanceQuest("side_offering", 1);
          },
        });
      }

      for (const s of this.spirits) {
        if (s.communed) continue;
        setBest(dist2D(this.px, this.pz, s.x, s.z), 4.6, {
          key: "E",
          text: `Commune with ${s.name}`,
          kind: "spirit",
          run: () => {
            s.communed = true;
            s.mesh.visible = false;
            this.markers.set(s.key, "spirit");
            this.stats.spiritsCommuned++;
            this.spirit = this.maxSpirit;
            this.grantXp(75);
            if (s.kind === "ciguapa") {
              this.addItem("ciguapa_plume", 1);
              this.unlockCodex("ciguapa");
              this.toast("The Ciguapa gifts you a Moon-Plume!", "mythic");
            } else {
              this.addItem("spirit_essence", 1);
              this.unlockCodex("hupia");
              this.toast(`${s.name} shares ancestral wisdom!`, "mythic");
              this.advanceQuest("side_hupia", 1);
            }
            this.sound.play("spirit");
            this.effects?.burst(s.x, s.y + 1.4, s.z, 0x2dd4bf, 24, 5, 0.9, 1.5);
          },
        });
      }

      for (const n of this.npcs) {
        if (n.kind === "villager" || n.kind === "defender") continue;
        setBest(dist2D(this.px, this.pz, n.x, n.z), 4.2, {
          key: "E",
          text: `Speak with ${n.name}`,
          kind: "npc",
          run: () => this.openNpcDialogue(n),
        });
      }

      for (let i = 0; i < this.vessels.length; i++) {
        const b = this.vessels[i];
        const maxD = b.kind === "galleon" ? 10 : b.kind === "caravel" ? 8 : 5;
        setBest(dist2D(this.px, this.pz, b.x, b.z), maxD, {
          key: "E",
          text: b.enemy && !b.seized ? `Commandeer ${b.kind}` : `Board ${b.kind}`,
          kind: "boat",
          run: () => {
            this.aboardIdx = i;
            this.sound.play("boat");
            if (b.enemy && !b.seized) {
              b.seized = true;
              this.stats.shipsSeized++;
              this.toast(`You seized the enemy ${b.kind}!`, "quest");
              this.advanceQuest("side_armada", 1);
            }
          },
        });
      }
    }

    if (this.input.interactJustPressed && this.currentPrompt) {
      this.currentPrompt.run();
      this.emitHud();
    }
  }

  private openNpcDialogue(n: NpcEntity) {
    const choices: DialogueChoice[] = [];
    if (n.kind === "elder") {
      choices.push({ id: "heal", label: "Rest & restore vitality", action: "heal" });
      choices.push({ id: "lore", label: "Tell me of this island", action: "lore" });
    } else if (n.kind === "shaman") {
      choices.push({ id: "bless", label: "Receive Atabey's blessing", action: "blessing" });
      const hq = this.quests.find((q) => q.questId === "side_hupia");
      if (hq?.status === "available") {
        choices.push({ id: "qh", label: "Accept: Whispers of the Hupia", action: "quest", questId: "side_hupia" });
      }
      const mq = this.quests.find((q) => q.questId === "mythic_coabey");
      if (mq?.status === "available") {
        choices.push({ id: "qm", label: "Accept: Wrath of Coabey", action: "quest", questId: "mythic_coabey" });
      }
      choices.push({ id: "lore", label: "Speak of the spirits", action: "lore" });
    } else if (n.kind === "merchant") {
      choices.push({ id: "bs", label: "Buy Bija Salve (25 Guanín)", action: "trade_buy_salve" });
      choices.push({ id: "ba", label: "Buy 15 Arrows (15 Guanín)", action: "trade_buy_arrows" });
      choices.push({ id: "sr", label: "Sell a rare relic", action: "trade_sell_relic" });
      const cq = this.quests.find((q) => q.questId === "side_chests");
      if (cq?.status === "available") {
        choices.push({ id: "qc", label: "Accept: Treasures of the Archipelago", action: "quest", questId: "side_chests" });
      }
    } else if (n.kind === "crafter") {
      choices.push({ id: "cr", label: "Open Crafting & Upgrades", action: "craft" });
      choices.push({ id: "st", label: "Open Barbacoa Vault", action: "storage" });
    }
    choices.push({ id: "bye", label: "Farewell", action: "close" });

    this.dialogue = {
      npcId: n.id,
      name: n.name,
      role: n.role,
      islandName: ISLAND_MAP[n.islandId]?.name ?? "The Isles",
      text: n.greeting,
      accent: n.kind === "shaman" ? "#2dd4bf" : "#e5b55c",
      choices,
    };
    this.input.setActive(false);
    this.emitHud();
  }

  private updateCamera(dt: number) {
    if (this.mode === "title") {
      // Sweeping cinematic orbital vista over Aroa-Yara's golden bay & galleon!
      const a = this.simTime * 0.08 + 0.6;
      const cx = -165 + Math.cos(a) * 92;
      const cz = 175 + Math.sin(a) * 92;
      const cy = 28 + Math.sin(this.simTime * 0.25) * 4;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(-165, 6, 178);
      return;
    }

    const shakeX = (Math.random() - 0.5) * this.shake;
    const shakeY = (Math.random() - 0.5) * this.shake;

    if (this.firstPerson && this.aboardIdx < 0) {
      this.camera.position.set(this.px + shakeX, this.py + 1.68 + shakeY, this.pz);
      const lx = this.px + Math.sin(this.camYaw) * 10;
      const lz = this.pz - Math.cos(this.camYaw) * 10;
      const ly = this.py + 1.68 - Math.sin(this.camPitch) * 10;
      this.camera.lookAt(lx, ly, lz);
      return;
    }

    const aboard = this.aboardIdx >= 0 ? this.vessels[this.aboardIdx] : null;
    const dist = aboard
      ? aboard.kind === "galleon"
        ? 22
        : aboard.kind === "caravel"
          ? 17
          : 10.5
      : 7.2;
    const height = aboard ? 4.8 : 2.15;
    const tx = this.px - Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist;
    const tz = this.pz + Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist;
    let ty = this.py + height + Math.sin(this.camPitch) * dist;
    const floorAtCam = Math.max(0.4, getHeight(tx, tz) + 0.85);
    if (ty < floorAtCam) ty = floorAtCam;

    const smooth = clamp(dt * 14, 0, 1);
    this.camPos.lerp(this.scratchV.set(tx, ty, tz), smooth);
    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);

    const lookX = this.px + Math.sin(this.camYaw) * 3.5;
    const lookZ = this.pz - Math.cos(this.camYaw) * 3.5;
    const lookY = this.py + (aboard ? 2.2 : 1.55);
    this.camLook.lerp(this.scratchV.set(lookX, lookY, lookZ), smooth);
    this.camera.lookAt(this.camLook);
  }

  private updateEnvironment(dt: number) {
    if (!this.skySea || !this.world || !this.effects) return;
    this.world.windUniform.value = this.simTime;

    const aboard = this.aboardIdx >= 0 ? this.vessels[this.aboardIdx] : null;
    const wake = aboard
      ? {
          x: aboard.x,
          z: aboard.z,
          yaw: aboard.yaw,
          width: aboard.kind === "galleon" ? 2.8 : aboard.kind === "caravel" ? 2.2 : 0.75,
          speed: Math.abs(aboard.speed),
        }
      : null;

    this.skySea.update(this.simTime, this.timeOfDay, this.weather, this.px, this.pz, this.spiritVision, wake);

    const isNight = this.timeOfDay < 5.6 || this.timeOfDay > 18.8;
    const nightFactor = isNight ? 1 : this.timeOfDay > 17.5 ? (this.timeOfDay - 17.5) / 1.3 : this.timeOfDay < 6.8 ? (6.8 - this.timeOfDay) / 1.2 : 0;
    const isStorm = this.weather === "storm";

    if (isStorm) {
      this.stormFlashTimer -= dt;
      if (this.stormFlashTimer <= 0) {
        this.stormFlashTimer = 7 + Math.random() * 12;
        this.sound.play("thunder");
        this.skySea.sunLight.intensity = 6;
      }
    }

    this.effects.update(
      dt,
      this.simTime,
      this.px,
      this.py,
      this.pz,
      this.shieldTimer > 0 ? 1 : 0,
      clamp(nightFactor, 0, 1),
      isStorm,
      this.world.fires
    );

    // Reposition pooled fire lights to nearest 2 campfires/braziers
    let f1: { x: number; y: number; z: number } | null = null;
    let f2: { x: number; y: number; z: number } | null = null;
    let d1 = 9999;
    let d2 = 9999;
    for (let i = 0; i < this.world.fires.length; i++) {
      const f = this.world.fires[i];
      const d = Math.hypot(f.x - this.px, f.z - this.pz);
      if (d < d1) {
        d2 = d1; f2 = f1; d1 = d; f1 = f;
      } else if (d < d2) {
        d2 = d; f2 = f;
      }
    }
    const flicker = 1 + Math.sin(this.simTime * 11.3) * 0.14 + Math.cos(this.simTime * 17.7) * 0.08;
    const firePower = (2.2 + clamp(nightFactor, 0, 1) * 9.5) * flicker;
    [f1, f2].forEach((f, idx) => {
      const pl = this.fireLights[idx];
      if (f && (idx === 0 ? d1 : d2) < 60) {
        pl.position.set(f.x, f.y + 1.8, f.z);
        pl.intensity = firePower;
      } else {
        pl.intensity = 0;
      }
    });

    // Subtle hero Tidecall / Spirit Vision glow at dusk & night
    this.heroLight.position.set(this.px, this.py + 1.8, this.pz);
    this.heroLight.color.setHex(this.spiritVision ? 0x2dd4bf : 0xffd28a);
    this.heroLight.intensity = this.spiritVision ? 8.5 : clamp(nightFactor, 0, 1) * 3.8;

    this.sound.tick(dt, isNight, isStorm);
  }

  private emitHud() {
    const now = performance.now();
    this.toasts = this.toasts.filter((t) => now - t.at < 4200);
    this.damages = this.damages.filter((d) => now - d.at < 850);
    if (this.regionBanner && now - this.regionBanner.at > 4000) this.regionBanner = null;

    // Collect radar blips within 200m
    const blips: RadarBlip[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (dist2D(this.px, this.pz, e.x, e.z) < (e.isBoss ? 500 : 140)) {
        blips.push({ x: e.x, z: e.z, kind: e.isBoss ? "boss" : "enemy" });
      }
    }
    for (const n of this.npcs) {
      if (n.kind === "villager") continue;
      if (dist2D(this.px, this.pz, n.x, n.z) < 120) {
        blips.push({ x: n.x, z: n.z, kind: n.kind === "defender" ? "ally" : "npc" });
      }
    }
    for (const v of this.vessels) {
      if (dist2D(this.px, this.pz, v.x, v.z) < 220) {
        blips.push({ x: v.x, z: v.z, kind: "ship" });
      }
    }
    if (this.world) {
      for (const sh of this.world.shrines) {
        if (!this.awakenedShrines.has(sh.id)) blips.push({ x: sh.x, z: sh.z, kind: "shrine" });
      }
      for (const vt of this.world.vaults) {
        if (dist2D(this.px, this.pz, vt.x, vt.z) < 120) blips.push({ x: vt.x, z: vt.z, kind: "vault" });
      }
      if (this.spiritVision) {
        for (const ch of this.world.chests) {
          if (!ch.opened && dist2D(this.px, this.pz, ch.x, ch.z) < 180) {
            blips.push({ x: ch.x, z: ch.z, kind: "chest" });
          }
        }
      }
    }
    for (const s of this.spirits) {
      if (!s.communed && (this.spiritVision || dist2D(this.px, this.pz, s.x, s.z) < 70)) {
        blips.push({ x: s.x, z: s.z, kind: "spirit" });
      }
    }
    const aq = QUEST_MAP[this.activeQuestId];
    if (aq) blips.push({ x: aq.targetPos.x, z: aq.targetPos.z, kind: "quest", label: aq.title });
    if (this.waypoint) blips.push({ x: this.waypoint.x, z: this.waypoint.z, kind: "waypoint" });

    // Nearest active boss bar
    let boss: BossBarInfo | null = null;
    for (const e of this.enemies) {
      if (e.alive && e.isBoss && dist2D(this.px, this.pz, e.x, e.z) < 52) {
        boss = {
          name: e.name,
          title: e.title ?? "Commander",
          hp: Math.max(0, Math.round(e.hp)),
          maxHp: e.maxHp,
          color: e.archetype === "serpent" ? "#06b6d4" : e.archetype === "inquisitor" ? "#a855f7" : "#dc2626",
        };
        break;
      }
    }

    const reg = findRegion(this.px, this.pz);
    const nearVault = !!this.world?.vaults.some((v) => dist2D(this.px, this.pz, v.x, v.z) < 6.5);

    this.onHud({
      mode: this.mode,
      loading: this.loading,
      loadProgress: this.loadProgress,
      loadLabel: this.loadLabel,
      heroId: this.heroId,
      heroName: this.heroName,
      hp: Math.round(this.hp),
      maxHp: Math.round(this.maxHp),
      stamina: Math.round(this.stamina),
      maxStamina: Math.round(this.maxStamina),
      spirit: Math.round(this.spirit),
      maxSpirit: Math.round(this.maxSpirit),
      level: this.level,
      xp: this.xp,
      xpNext: this.xpForNext(),
      guanin: this.guanin,
      equippedWeapon: this.equippedWeapon,
      unlockedWeapons: [...this.unlockedWeapons],
      weaponTiers: { ...this.weaponTiers },
      ammoArrows: this.getQty(this.backpack, "arrow"),
      ammoShot: this.getQty(this.backpack, "powder_shot"),
      surgeCooldown: clamp(this.surgeCd / 6.5, 0, 1),
      dodgeCooldown: clamp(this.dodgeCd / 0.9, 0, 1),
      spiritVision: this.spiritVision,
      shieldActive: this.shieldTimer > 0,
      buffLabel: this.buffKind ? `${this.buffKind.toUpperCase()} ${Math.ceil(this.buffTimer)}s` : null,
      aboardKind: this.aboardIdx >= 0 ? this.vessels[this.aboardIdx].kind : null,
      swimming: this.swimming,
      firstPerson: this.firstPerson,
      playerX: this.px,
      playerZ: this.pz,
      playerYaw: this.pyaw,
      camYaw: this.camYaw,
      speed: Math.hypot(this.pvx, this.pvz),
      regionId: reg?.id ?? "open_sea",
      regionName: reg?.name ?? "The Sovereign Sea",
      regionSubtitle: reg?.subtitle ?? "Open Archipelago Waters",
      regionBanner: this.regionBanner,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      alertLevel: this.alertLevel,
      fps: this.liveFps,
      frameMs: this.liveMs,
      drawCalls: this.renderer.info.render.calls,
      effectiveQuality: this.effectiveQuality,
      prompt: this.currentPrompt ? { key: this.currentPrompt.key, text: this.currentPrompt.text, kind: this.currentPrompt.kind } : null,
      boss,
      activeQuestId: this.activeQuestId,
      quests: this.quests.map((q) => ({ ...q })),
      backpack: this.backpack.map((b) => ({ ...b })),
      storage: this.storage.map((s) => ({ ...s })),
      liberatedIslands: [...this.liberatedIslands],
      awakenedShrines: [...this.awakenedShrines],
      defeatedBosses: [...this.defeatedBosses],
      discoveredCodex: [...this.discoveredCodex],
      stats: { ...this.stats },
      waypoint: this.waypoint,
      blips,
      toasts: [...this.toasts],
      damages: [...this.damages],
      hitMarker: this.hitMarker,
      hurtFlash: this.hurtFlash,
      dialogue: this.dialogue,
      pointerLocked: this.input.pointerLocked,
      victory: this.victory,
      nearVault,
      savedAt: this.savedAt,
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.onResize);
    this.input.detach();
    this.sound.dispose();
    this.skySea?.dispose();
    this.clearEntities();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
