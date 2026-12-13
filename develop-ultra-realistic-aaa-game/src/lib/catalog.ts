export type WeaponId =
  | "tidecall"
  | "macana"
  | "azagaya"
  | "bow"
  | "dagger"
  | "cutlass"
  | "arquebus";

export type ItemCategory = "consumable" | "material" | "ammo" | "relic" | "weapon_part";
export type ItemRarity = "common" | "uncommon" | "rare" | "mythic";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  subtitle: string;
  kind: "magic" | "melee" | "ranged" | "hybrid";
  damage: number;
  range: number;
  cooldown: number;
  staminaCost: number;
  critChance: number;
  knockback: number;
  ammoItem?: string;
  hotkey: string;
  color: string;
  description: string;
  historicalNote: string;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: ItemRarity;
  value: number;
  maxStack: number;
  weight: number;
  icon: string;
  description: string;
  effect?: {
    hp?: number;
    stamina?: number;
    spirit?: number;
    buff?: "strength" | "haste" | "ward";
    duration?: number;
  };
}

export interface RecipeDef {
  id: string;
  name: string;
  category: "supplies" | "ammo" | "upgrade";
  description: string;
  ingredients: { itemId: string; qty: number }[];
  output?: { itemId: string; qty: number };
  upgradeWeapon?: WeaponId;
  guaninCost?: number;
}

export interface QuestDef {
  id: string;
  title: string;
  category: "main" | "side" | "mythic";
  giver: string;
  islandId: string;
  summary: string;
  objective: string;
  target: number;
  rewardXp: number;
  rewardGuanin: number;
  rewardItems?: { itemId: string; qty: number }[];
  unlockWeapon?: WeaponId;
  targetPos: { x: number; z: number };
  nextQuestId?: string;
}

export interface CodexEntry {
  id: string;
  title: string;
  category: "islands" | "culture" | "mythology" | "villains" | "fauna" | "weapons";
  subtitle: string;
  body: string;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  tidecall: {
    id: "tidecall",
    name: "Tidecall Staff",
    subtitle: "Ancestral Sea Focus",
    kind: "magic",
    damage: 24,
    range: 34,
    cooldown: 0.28,
    staminaCost: 0,
    critChance: 0.14,
    knockback: 4.5,
    hotkey: "1",
    color: "#2dd4bf",
    description: "Fires pressurized turquoise tide pulses that stagger raiders and pierce light shields.",
    historicalNote: "A fictionalized ceremonial staff inlaid with sea-green jadeite and carved shell.",
  },
  macana: {
    id: "macana",
    name: "Macana War Club",
    subtitle: "Palmwood & Flint",
    kind: "melee",
    damage: 42,
    range: 3.6,
    cooldown: 0.52,
    staminaCost: 11,
    critChance: 0.18,
    knockback: 9.2,
    hotkey: "2",
    color: "#d97706",
    description: "Broad, flat-edged hardwood club that cleaves multiple foes with brutal knockback.",
    historicalNote: "Historically crafted by Taíno and Carib warriors from dense black palm wood (guayacán).",
  },
  azagaya: {
    id: "azagaya",
    name: "Azagaya Spear",
    subtitle: "Fire-Hardened Javelin",
    kind: "hybrid",
    damage: 34,
    range: 5.2,
    cooldown: 0.4,
    staminaCost: 8,
    critChance: 0.2,
    knockback: 6.5,
    hotkey: "3",
    color: "#eab308",
    description: "Long-reach lunging thrust. Hold attack briefly to hurl a piercing javelin at distant foes.",
    historicalNote: "Light wooden spears tipped with bone, stingray spine, or fire-hardened points.",
  },
  bow: {
    id: "bow",
    name: "Yarey Recurve Bow",
    subtitle: "Feathered Reed Arrows",
    kind: "ranged",
    damage: 38,
    range: 58,
    cooldown: 0.55,
    staminaCost: 6,
    critChance: 0.28,
    knockback: 3.8,
    ammoItem: "arrow",
    hotkey: "4",
    color: "#84cc16",
    description: "High-precision bow with soaring ballistic arrows and heavy critical strikes.",
    historicalNote: "Strung with twisted plant fiber and paired with cane arrows fletched with tropical plumes.",
  },
  dagger: {
    id: "dagger",
    name: "Pedernal Dagger",
    subtitle: "Knapped Flint Blade",
    kind: "melee",
    damage: 22,
    range: 2.6,
    cooldown: 0.2,
    staminaCost: 5,
    critChance: 0.34,
    knockback: 2.2,
    hotkey: "5",
    color: "#94a3b8",
    description: "Blazing-fast strikes with a high critical rate. Ideal right after a dodge roll.",
    historicalNote: "Flint and chert blades were prized trade items across the Greater Antilles.",
  },
  cutlass: {
    id: "cutlass",
    name: "Toledo Cutlass",
    subtitle: "Captured Steel Saber",
    kind: "melee",
    damage: 48,
    range: 3.5,
    cooldown: 0.34,
    staminaCost: 9,
    critChance: 0.24,
    knockback: 5.5,
    hotkey: "6",
    color: "#e2e8f0",
    description: "Balanced forged-steel saber seized from a corsair captain. Slices cleanly through armor.",
    historicalNote: "Early 16th-century Iberian steel blades carried aboard expedition caravels.",
  },
  arquebus: {
    id: "arquebus",
    name: "Matchlock Arquebus",
    subtitle: "Captured Black-Powder Gun",
    kind: "ranged",
    damage: 105,
    range: 62,
    cooldown: 1.85,
    staminaCost: 10,
    critChance: 0.22,
    knockback: 12,
    ammoItem: "powder_shot",
    hotkey: "7",
    color: "#f97316",
    description: "Devastating thunderous shot with heavy smoke and stagger, balanced by a slow reload.",
    historicalNote: "Early matchlock firearms used in coastal forts, turned back against the invaders.",
  },
};

export const WEAPON_ORDER: WeaponId[] = [
  "tidecall",
  "macana",
  "azagaya",
  "bow",
  "dagger",
  "cutlass",
  "arquebus",
];

export const ITEMS: Record<string, ItemDef> = {
  casabe: {
    id: "casabe",
    name: "Casabe Bread",
    category: "consumable",
    rarity: "common",
    value: 10,
    maxStack: 20,
    weight: 0.3,
    icon: "🫓",
    description: "Crisp flatbread baked from grated yuca on a clay burén. Restores 40 HP.",
    effect: { hp: 40 },
  },
  guava: {
    id: "guava",
    name: "Wild Guava",
    category: "consumable",
    rarity: "common",
    value: 6,
    maxStack: 30,
    weight: 0.2,
    icon: "🍈",
    description: "Sweet island fruit loved by the ancestral Hupia. Restores 22 HP & 25 Stamina.",
    effect: { hp: 22, stamina: 25 },
  },
  coconut: {
    id: "coconut",
    name: "Green Coconut",
    category: "consumable",
    rarity: "common",
    value: 8,
    maxStack: 20,
    weight: 0.5,
    icon: "🥥",
    description: "Cool restorative water. Restores 18 HP and 60 Stamina.",
    effect: { hp: 18, stamina: 60 },
  },
  roasted_boar: {
    id: "roasted_boar",
    name: "Barbacoa Roast",
    category: "consumable",
    rarity: "uncommon",
    value: 22,
    maxStack: 15,
    weight: 0.6,
    icon: "🍖",
    description: "Slow-smoked meat from the barbacoa rack. Restores 75 HP and boosts strength.",
    effect: { hp: 75, buff: "strength", duration: 30 },
  },
  bija_salve: {
    id: "bija_salve",
    name: "Bija Healing Salve",
    category: "consumable",
    rarity: "uncommon",
    value: 28,
    maxStack: 15,
    weight: 0.2,
    icon: "🏺",
    description: "Crimson annatto & herbal balm. Restores 95 HP and grants brief ward.",
    effect: { hp: 95, buff: "ward", duration: 15 },
  },
  cohoba_elixir: {
    id: "cohoba_elixir",
    name: "Cohoba Spirit Draught",
    category: "consumable",
    rarity: "rare",
    value: 45,
    maxStack: 10,
    weight: 0.2,
    icon: "✨",
    description: "Sacred behique infusion. Restores 60 Spirit and 40 HP.",
    effect: { hp: 40, spirit: 60 },
  },
  arrow: {
    id: "arrow",
    name: "Feathered Arrow",
    category: "ammo",
    rarity: "common",
    value: 2,
    maxStack: 99,
    weight: 0.05,
    icon: "🏹",
    description: "Cane shaft tipped with knapped flint and macaw fletching.",
  },
  powder_shot: {
    id: "powder_shot",
    name: "Black-Powder Shot",
    category: "ammo",
    rarity: "uncommon",
    value: 8,
    maxStack: 50,
    weight: 0.12,
    icon: "💣",
    description: "Lead ball and measured powder charge for the matchlock arquebus.",
  },
  yuca_root: {
    id: "yuca_root",
    name: "Yuca Root",
    category: "material",
    rarity: "common",
    value: 5,
    maxStack: 50,
    weight: 0.3,
    icon: "🥔",
    description: "Staple cassava harvested from raised conuco mounds.",
  },
  cohoba_leaf: {
    id: "cohoba_leaf",
    name: "Cohoba Seed & Leaf",
    category: "material",
    rarity: "uncommon",
    value: 14,
    maxStack: 30,
    weight: 0.1,
    icon: "🌿",
    description: "Ceremonial botanical used by behiques to commune with the zemís.",
  },
  flint_shard: {
    id: "flint_shard",
    name: "Flint Shard",
    category: "material",
    rarity: "common",
    value: 7,
    maxStack: 50,
    weight: 0.2,
    icon: "🪨",
    description: "Razor-edged chert stone for arrowheads and weapon edges.",
  },
  hardwood: {
    id: "hardwood",
    name: "Guayacán Timber",
    category: "material",
    rarity: "common",
    value: 8,
    maxStack: 50,
    weight: 0.5,
    icon: "🪵",
    description: "Dense ironwood prized for macanas, spears, and canoe ribs.",
  },
  macaw_feather: {
    id: "macaw_feather",
    name: "Scarlet Macaw Plume",
    category: "material",
    rarity: "uncommon",
    value: 18,
    maxStack: 30,
    weight: 0.05,
    icon: "🪶",
    description: "Brilliant crimson-and-gold feather used for arrows and cacique crests.",
  },
  sea_pearl: {
    id: "sea_pearl",
    name: "Lagoon Pearl",
    category: "material",
    rarity: "rare",
    value: 42,
    maxStack: 20,
    weight: 0.1,
    icon: "🦪",
    description: "Lustrous iridescent pearl gathered from the coral shoals.",
  },
  black_powder: {
    id: "black_powder",
    name: "Saltpeter Keg",
    category: "material",
    rarity: "uncommon",
    value: 20,
    maxStack: 25,
    weight: 0.4,
    icon: "🛢️",
    description: "Captured expedition powder, useful for crafting arquebus charges.",
  },
  guanin_relic: {
    id: "guanin_relic",
    name: "Guanín Medallion",
    category: "relic",
    rarity: "rare",
    value: 65,
    maxStack: 20,
    weight: 0.3,
    icon: "🪙",
    description: "Sacred hammered gold-copper alloy disc shining with solar warmth.",
  },
  spirit_essence: {
    id: "spirit_essence",
    name: "Hupia Essence",
    category: "relic",
    rarity: "rare",
    value: 55,
    maxStack: 25,
    weight: 0.05,
    icon: "💠",
    description: "Glowing turquoise dew left where ancestral spirits brush the mortal world.",
  },
  obsidian_heart: {
    id: "obsidian_heart",
    name: "Obsidian Heart",
    category: "relic",
    rarity: "mythic",
    value: 120,
    maxStack: 10,
    weight: 0.5,
    icon: "🖤",
    description: "Smoldering volcanic core dropped by Maboya shadow fiends.",
  },
  ciguapa_plume: {
    id: "ciguapa_plume",
    name: "Ciguapa Moon-Plume",
    category: "relic",
    rarity: "mythic",
    value: 140,
    maxStack: 10,
    weight: 0.05,
    icon: "🌙",
    description: "Shimmering midnight strand gifted by the elusive forest spirit.",
  },
  storm_core: {
    id: "storm_core",
    name: "Heart of Hurakán",
    category: "relic",
    rarity: "mythic",
    value: 300,
    maxStack: 5,
    weight: 0.4,
    icon: "⚡",
    description: "Crackling tempest gem claimed from Guabancex's Herald atop Coabey.",
  },
  citadel_seal: {
    id: "citadel_seal",
    name: "Governor's Signet",
    category: "relic",
    rarity: "mythic",
    value: 250,
    maxStack: 1,
    weight: 0.2,
    icon: "👑",
    description: "Broken bronze seal of Fuerte Hierro — proof the archipelago stands free.",
  },
  zemi_stone: {
    id: "zemi_stone",
    name: "Trigonolito Zemí",
    category: "relic",
    rarity: "mythic",
    value: 180,
    maxStack: 10,
    weight: 0.8,
    icon: "🔺",
    description: "Three-pointed carved spirit stone embodying the living power of Yúcahu and Atabey.",
  },
};

export const RECIPES: RecipeDef[] = [
  {
    id: "craft_casabe",
    name: "Bake Casabe Bread (×2)",
    category: "supplies",
    description: "Press and toast fresh yuca into hearty travel bread.",
    ingredients: [{ itemId: "yuca_root", qty: 2 }],
    output: { itemId: "casabe", qty: 2 },
  },
  {
    id: "craft_salve",
    name: "Mix Bija Healing Salve",
    category: "supplies",
    description: "Blend cohoba leaf and guava into a potent restorative balm.",
    ingredients: [
      { itemId: "cohoba_leaf", qty: 1 },
      { itemId: "guava", qty: 2 },
    ],
    output: { itemId: "bija_salve", qty: 1 },
  },
  {
    id: "craft_elixir",
    name: "Brew Cohoba Spirit Draught",
    category: "supplies",
    description: "Distill ancestral essence and cohoba seeds for rapid Spirit recovery.",
    ingredients: [
      { itemId: "cohoba_leaf", qty: 2 },
      { itemId: "spirit_essence", qty: 1 },
    ],
    output: { itemId: "cohoba_elixir", qty: 1 },
  },
  {
    id: "craft_arrows",
    name: "Fletch Arrows (×12)",
    category: "ammo",
    description: "Bind knapped flint tips and feathers onto straight shafts.",
    ingredients: [
      { itemId: "flint_shard", qty: 2 },
      { itemId: "hardwood", qty: 1 },
    ],
    output: { itemId: "arrow", qty: 12 },
  },
  {
    id: "craft_shot",
    name: "Pack Black-Powder Shot (×6)",
    category: "ammo",
    description: "Measure captured saltpeter into ready arquebus charges.",
    ingredients: [
      { itemId: "black_powder", qty: 1 },
      { itemId: "flint_shard", qty: 1 },
    ],
    output: { itemId: "powder_shot", qty: 6 },
  },
  {
    id: "up_tidecall",
    name: "Attune Tidecall Staff (+1 Tier)",
    category: "upgrade",
    description: "Increases Tidecall damage by +25% and range.",
    ingredients: [
      { itemId: "sea_pearl", qty: 1 },
      { itemId: "spirit_essence", qty: 1 },
    ],
    guaninCost: 60,
    upgradeWeapon: "tidecall",
  },
  {
    id: "up_macana",
    name: "Sun-Forge Macana (+1 Tier)",
    category: "upgrade",
    description: "Inlay guanín and flint to raise Macana damage by +25%.",
    ingredients: [
      { itemId: "hardwood", qty: 2 },
      { itemId: "guanin_relic", qty: 1 },
    ],
    guaninCost: 50,
    upgradeWeapon: "macana",
  },
  {
    id: "up_bow",
    name: "Reinforce Yarey Bow (+1 Tier)",
    category: "upgrade",
    description: "String with seasoned cord and macaw charm for +25% damage.",
    ingredients: [
      { itemId: "hardwood", qty: 2 },
      { itemId: "macaw_feather", qty: 2 },
    ],
    guaninCost: 50,
    upgradeWeapon: "bow",
  },
  {
    id: "up_azagaya",
    name: "Harden Azagaya Spear (+1 Tier)",
    category: "upgrade",
    description: "Temper the tip with flint and obsidian for +25% damage.",
    ingredients: [
      { itemId: "flint_shard", qty: 3 },
      { itemId: "hardwood", qty: 1 },
    ],
    guaninCost: 45,
    upgradeWeapon: "azagaya",
  },
  {
    id: "up_cutlass",
    name: "Hone Toledo Cutlass (+1 Tier)",
    category: "upgrade",
    description: "Sharpen and bless the captured steel for +25% damage.",
    ingredients: [
      { itemId: "guanin_relic", qty: 1 },
      { itemId: "flint_shard", qty: 2 },
    ],
    guaninCost: 80,
    upgradeWeapon: "cutlass",
  },
];

export const QUESTS: QuestDef[] = [
  {
    id: "main_dawn",
    title: "Dawn of Red Sails",
    category: "main",
    giver: "Elder Iri",
    islandId: "aroa_yara",
    summary: "Invader launches have struck the northern beach of Aroa-Yara. Drive back the landing party alongside your village defenders.",
    objective: "Defeat the raiders on Aroa-Yara's shore",
    target: 5,
    rewardXp: 120,
    rewardGuanin: 60,
    rewardItems: [
      { itemId: "bija_salve", qty: 2 },
      { itemId: "arrow", qty: 15 },
    ],
    targetPos: { x: -120, z: 120 },
    nextQuestId: "main_sungate",
  },
  {
    id: "main_sungate",
    title: "The Sun Gate Awakens",
    category: "main",
    giver: "Elder Ina",
    islandId: "aroa_yara",
    summary: "Climb the carved steps above the Grand Batey and awaken the ancient Zemí altar of the Sun Gate to restore ancestral protection.",
    objective: "Awaken the Sun Gate Zemí altar",
    target: 1,
    rewardXp: 140,
    rewardGuanin: 50,
    rewardItems: [{ itemId: "zemi_stone", qty: 1 }],
    targetPos: { x: -215, z: 220 },
    nextQuestId: "main_maruva",
  },
  {
    id: "main_maruva",
    title: "Free the Shipwrights",
    category: "main",
    giver: "Elder Nima",
    islandId: "maruva",
    summary: "Sail east across the turquoise channel to Maruva. Defeat Capitán Morales and reclaim the boatbuilders' harbor.",
    objective: "Defeat Capitán Morales at Maruva",
    target: 1,
    rewardXp: 240,
    rewardGuanin: 120,
    rewardItems: [{ itemId: "guanin_relic", qty: 1 }],
    unlockWeapon: "cutlass",
    targetPos: { x: 220, z: 110 },
    nextQuestId: "main_cayama",
  },
  {
    id: "main_cayama",
    title: "Cliffs of Cayama",
    category: "main",
    giver: "Elder Arani",
    islandId: "cayama",
    summary: "The eastern limestone cliffs are under siege. Defeat Capitán Salgado and liberate the terraced farms of Cayama.",
    objective: "Defeat Capitán Salgado at Cayama",
    target: 1,
    rewardXp: 280,
    rewardGuanin: 140,
    rewardItems: [{ itemId: "cohoba_elixir", qty: 2 }],
    targetPos: { x: 310, z: -155 },
    nextQuestId: "main_itana",
  },
  {
    id: "main_itana",
    title: "Stars Over Itana",
    category: "main",
    giver: "Behique Boinayel",
    islandId: "itana",
    summary: "An Inquisitor-Alchemist defiles the Star Temple highlands. Banish him and cleanse the monolith sanctuary.",
    objective: "Defeat Inquisitor Fray Toribio at Itana",
    target: 1,
    rewardXp: 320,
    rewardGuanin: 160,
    rewardItems: [{ itemId: "spirit_essence", qty: 2 }],
    targetPos: { x: -20, z: -230 },
    nextQuestId: "main_itabo",
  },
  {
    id: "main_itabo",
    title: "Valley of the Sun",
    category: "main",
    giver: "Elder Ina",
    islandId: "itabo",
    summary: "Reclaim the emerald lagoon of Itabo from Capitán Herrera and shatter the slavers' foothold in the west.",
    objective: "Defeat Capitán Herrera at Itabo",
    target: 1,
    rewardXp: 320,
    rewardGuanin: 160,
    rewardItems: [{ itemId: "sea_pearl", qty: 2 }],
    targetPos: { x: -300, z: -115 },
    nextQuestId: "main_citadel",
  },
  {
    id: "main_citadel",
    title: "Fall of Fuerte Hierro",
    category: "main",
    giver: "Council of Caciques",
    islandId: "fuerte_hierro",
    summary: "Storm the stone bastion of Fuerte Hierro in the far north and overthrow Governor-General Don Rodrigo de Valderrama.",
    objective: "Defeat Governor-General Valderrama",
    target: 1,
    rewardXp: 750,
    rewardGuanin: 500,
    rewardItems: [{ itemId: "citadel_seal", qty: 1 }],
    unlockWeapon: "arquebus",
    targetPos: { x: 40, z: -465 },
  },
  {
    id: "side_offering",
    title: "The Behique's Offering",
    category: "side",
    giver: "Behique Boinayel",
    islandId: "aroa_yara",
    summary: "Gather wild island harvests from conuco gardens and jungle trails for the evening cohoba ceremony.",
    objective: "Forage 5 wild plants or harvests",
    target: 5,
    rewardXp: 110,
    rewardGuanin: 45,
    rewardItems: [{ itemId: "cohoba_elixir", qty: 2 }],
    targetPos: { x: -165, z: 205 },
  },
  {
    id: "side_hupia",
    title: "Whispers of the Hupia",
    category: "mythic",
    giver: "Behique Boinayel",
    islandId: "itana",
    summary: "Toggle Spirit Vision (T) to perceive the luminous Hupia spirits drifting beside ancient ruins and commune with three of them.",
    objective: "Commune with 3 Hupia spirits",
    target: 3,
    rewardXp: 220,
    rewardGuanin: 90,
    rewardItems: [{ itemId: "spirit_essence", qty: 3 }],
    targetPos: { x: -20, z: -245 },
  },
  {
    id: "side_chests",
    title: "Treasures of the Archipelago",
    category: "side",
    giver: "Merchant Yuca",
    islandId: "maruva",
    summary: "Recover stolen guanín and expedition supplies locked inside chests across the islands, reefs, and forts.",
    objective: "Open 5 treasure chests",
    target: 5,
    rewardXp: 180,
    rewardGuanin: 150,
    rewardItems: [{ itemId: "guanin_relic", qty: 2 }],
    targetPos: { x: 195, z: 150 },
  },
  {
    id: "side_armada",
    title: "Armada Reclaimed",
    category: "side",
    giver: "Elder Nima",
    islandId: "maruva",
    summary: "Swim or sail alongside an enemy caravel or galleon and press E to take the helm for the resistance.",
    objective: "Commandeer an enemy ship",
    target: 1,
    rewardXp: 200,
    rewardGuanin: 110,
    rewardItems: [{ itemId: "powder_shot", qty: 12 }],
    targetPos: { x: 120, z: 40 },
  },
  {
    id: "mythic_coabey",
    title: "Wrath of Coabey",
    category: "mythic",
    giver: "Ancestral Voice",
    islandId: "coabey",
    summary: "Cross the western sea to the smoking volcano of Coabey, where Maboya fiends prowl and Guabancex's Herald rides the tempest.",
    objective: "Vanquish Guabancex's Herald",
    target: 1,
    rewardXp: 650,
    rewardGuanin: 350,
    rewardItems: [{ itemId: "storm_core", qty: 1 }],
    targetPos: { x: -435, z: 215 },
  },
];

export const CODEX: CodexEntry[] = [
  {
    id: "aroa_yara",
    title: "Aroa-Yara, The Sovereign Coast",
    category: "islands",
    subtitle: "Grand Capital of the Archipelago",
    body: "Uniting the twin shores of Aroa and Yara, this bustling coastal metropolis rises around a carved stone batey plaza, the Cacique's grand caney, weaving looms, pottery markets, and the towering Sun Gate temple.",
  },
  {
    id: "maruva",
    title: "Maruva & The Rain Court",
    category: "islands",
    subtitle: "Eastern Shipyard",
    body: "Master shipwrights carve sleek ceiba dugout canoas beneath the misty terrace of the Rain Court. Every current between the islands is sung into memory here.",
  },
  {
    id: "cayama",
    title: "Cayama, The Eastern Cliffs",
    category: "islands",
    subtitle: "Limestone Terraces",
    body: "Dramatic white cliffs shelter tiered conuco mounds rich with yuca, sweet potato, and maize. Its beacon fire warns the entire eastern channel of approaching sails.",
  },
  {
    id: "itana",
    title: "Itana, Star Temple Highlands",
    category: "islands",
    subtitle: "Astronomical Sanctuary",
    body: "Monolithic carved columns frame the solstice sky. Behiques travel here to read the stars, honor Atabey, and listen to the whispers of the Hupia.",
  },
  {
    id: "itabo",
    title: "Itabo, Valley of the Sun",
    category: "islands",
    subtitle: "Emerald Reef Lagoon",
    body: "A serene amphitheater of palms, wild guava groves, and shimmering coral shallows where sea turtles and the sacred guardian of Yúcahu glide.",
  },
  {
    id: "fuerte_hierro",
    title: "Fuerte Hierro",
    category: "islands",
    subtitle: "The Invader Citadel",
    body: "A grim coral-limestone fortress erected by Governor-General Valderrama. Its corner bastions, iron cannons, and anchored galleons cast a long shadow across the northern sea.",
  },
  {
    id: "coabey",
    title: "Coabey, The Volcanic Isle",
    category: "islands",
    subtitle: "Realm of Ash & Ancestors",
    body: "Named for the mythic dwelling of the departed, Coabey smokes softly over obsidian beaches. Here the veil between the living sea and the storm-spirits grows thin.",
  },
  {
    id: "bohio",
    title: "Bohío, Caney & Batey",
    category: "culture",
    subtitle: "Taíno-Inspired Architecture",
    body: "Round thatched bohíos built of hardwood posts and royal palm fronds shed hurricane winds with grace. At the heart of the settlement lies the rectangular caney of the cacique and the stone-lined batey used for areítos (ceremonial dances), councils, and ballgames.",
  },
  {
    id: "zemi",
    title: "Zemí (Trigonolitos)",
    category: "culture",
    subtitle: "Three-Pointed Spirit Stones",
    body: "Sculpted from stone, shell, or wood, zemís house ancestral and elemental spirits. Awakening a shrine restores vitality, expands spiritual power, and links the island back to the sea.",
  },
  {
    id: "barbacoa",
    title: "Barbacoa & Conuco",
    category: "culture",
    subtitle: "Storehouses & Raised Gardens",
    body: "The elevated wooden barbacoa preserves provisions and supplies safely above damp earth — serving as your shared storage vault across liberated villages. Conuco mounds nurture thriving crops of yuca without exhausting the soil.",
  },
  {
    id: "tidecall",
    title: "Tidecall & Sunburst",
    category: "weapons",
    subtitle: "Twin Gifts of Atabey & Yúcahu",
    body: "Combining the surging turquoise pulse of the sea with a radiant golden aegis of sunlight, the guardian channels both versions of the old legend into a single disciplined art.",
  },
  {
    id: "hupia",
    title: "Hupia (Opía)",
    category: "mythology",
    subtitle: "Luminous Ancestral Spirits",
    body: "In Taíno tradition, the hupia wander beneath the moon eating sweet guava fruit. In Spirit Vision they shimmer like sea-foam lanterns near ancient stones, offering wisdom and essence.",
  },
  {
    id: "ciguapa",
    title: "The Ciguapa",
    category: "mythology",
    subtitle: "Elusive Forest Guardian",
    body: "A swift, amber-eyed spirit of the deep highland groves whose footprints famously face backward. She protects sacred valleys from intruders.",
  },
  {
    id: "maboya",
    title: "Maboya",
    category: "mythology",
    subtitle: "Shadow of the Caves",
    body: "Restless nocturnal spirits of smoke and obsidian drawn to places scarred by greed and violence. Only fierce resolve — or sacred light — drives them back.",
  },
  {
    id: "guabancex",
    title: "Guabancex's Herald",
    category: "mythology",
    subtitle: "Avatar of the Hurakán",
    body: "Guabancex commands the roaring hurricane winds, flanked by thunder and flood. Her coiled tempest herald circles Coabey's caldera, testing any champion bold enough to climb the ash.",
  },
  {
    id: "valderrama",
    title: "Don Rodrigo de Valderrama",
    category: "villains",
    subtitle: "Governor-General of Fuerte Hierro",
    body: "A ruthless expedition commander clad in gilded steel who commands the red-sailed fleet. Driven by obsession with guanín gold, he refuses to yield the northern bastion.",
  },
  {
    id: "fauna_isles",
    title: "Wildlife of the Isles",
    category: "fauna",
    subtitle: "Living Sea & Canopy",
    body: "Scarlet macaws, soaring gulls, basking green iguanas, scurrying hutias, glowing cocuyo fireflies, leaping dolphins, and ancient sea turtles weave a thriving web of life across the archipelago.",
  },
];

export const STARTER_BACKPACK: { itemId: string; quantity: number }[] = [
  { itemId: "casabe", quantity: 4 },
  { itemId: "guava", quantity: 5 },
  { itemId: "coconut", quantity: 3 },
  { itemId: "arrow", quantity: 28 },
  { itemId: "flint_shard", quantity: 4 },
  { itemId: "hardwood", quantity: 3 },
  { itemId: "yuca_root", quantity: 3 },
];

export const STARTER_STORAGE: { itemId: string; quantity: number }[] = [
  { itemId: "casabe", quantity: 6 },
  { itemId: "bija_salve", quantity: 2 },
  { itemId: "arrow", quantity: 24 },
  { itemId: "hardwood", quantity: 6 },
  { itemId: "cohoba_leaf", quantity: 2 },
  { itemId: "guanin_relic", quantity: 1 },
];

export const QUEST_MAP: Record<string, QuestDef> = Object.fromEntries(
  QUESTS.map((q) => [q.id, q])
);
