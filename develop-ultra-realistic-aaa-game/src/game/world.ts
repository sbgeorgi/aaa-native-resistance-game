export const WORLD_SIZE = 1600;
export const WORLD_HALF = WORLD_SIZE / 2;
export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const dist2D = (ax: number, az: number, bx: number, bz: number) => Math.hypot(bx - ax, bz - az);

export function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Fast deterministic 2D value noise + FBM
function hash2(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function noise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x: number, z: number, octaves = 4): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * (noise2(x * freq, z * freq) * 2 - 1);
    freq *= 2.03;
    amp *= 0.5;
  }
  return v;
}

export type IslandBiome = "capital" | "tropical" | "cliff" | "highland" | "lagoon" | "fortress" | "volcano";

export interface IslandDef {
  id: string;
  name: string;
  subtitle: string;
  biome: IslandBiome;
  x: number;
  z: number;
  radius: number;
  peakHeight: number;
  peakOffset: { x: number; z: number };
  harborAngle: number; // direction from center toward main pier/beach
  plazaOffset: { x: number; z: number };
  shrineOffset: { x: number; z: number };
  shrineName: string;
  elderName: string;
  lore: string;
  bossId?: string;
  bossName?: string;
  bossTitle?: string;
  bossKind?: "captain" | "inquisitor" | "governor" | "serpent";
  canLiberate: boolean;
  seed: number;
  fastTravel: { x: number; z: number };
}

export const ISLANDS: IslandDef[] = [
  {
    id: "aroa_yara",
    name: "Aroa-Yara",
    subtitle: "The Sovereign Coast",
    biome: "capital",
    x: -170,
    z: 185,
    radius: 112,
    peakHeight: 24,
    peakOffset: { x: -46, z: 42 },
    harborAngle: 0.72, // NE toward central sea
    plazaOffset: { x: 10, z: -8 },
    shrineOffset: { x: -44, z: 34 },
    shrineName: "Sun Gate",
    elderName: "Elder Iri",
    lore: "The grand capital uniting Aroa and Yara — a bustling coastal city of thatched bohíos, a carved batey plaza, twin piers, and the Sun Gate temple.",
    canLiberate: true,
    seed: 101,
    fastTravel: { x: -156, z: 176 },
  },
  {
    id: "maruva",
    name: "Maruva",
    subtitle: "Eastern Shipyard & Rain Court",
    biome: "tropical",
    x: 215,
    z: 135,
    radius: 88,
    peakHeight: 20,
    peakOffset: { x: 30, z: 26 },
    harborAngle: -2.4, // NW toward central channel
    plazaOffset: { x: -12, z: -6 },
    shrineOffset: { x: 26, z: 24 },
    shrineName: "Rain Court",
    elderName: "Elder Nima",
    lore: "Home of the master boatbuilders whose dugout canoas outrun every caravel in the eastern channel.",
    bossId: "boss_morales",
    bossName: "Capitán Morales",
    bossTitle: "Corsair of the Red Sails",
    bossKind: "captain",
    canLiberate: true,
    seed: 202,
    fastTravel: { x: 196, z: 122 },
  },
  {
    id: "cayama",
    name: "Cayama",
    subtitle: "The Eastern Cliffs",
    biome: "cliff",
    x: 310,
    z: -155,
    radius: 90,
    peakHeight: 28,
    peakOffset: { x: 32, z: -24 },
    harborAngle: -2.2,
    plazaOffset: { x: -14, z: 10 },
    shrineOffset: { x: 28, z: -20 },
    shrineName: "Cliffside Sun Stone",
    elderName: "Elder Arani",
    lore: "Soaring limestone bluffs and terraced conuco gardens overlooking sparkling eastern reefs.",
    bossId: "boss_salgado",
    bossName: "Capitán Salgado",
    bossTitle: "Ironclad Siege Master",
    bossKind: "captain",
    canLiberate: true,
    seed: 303,
    fastTravel: { x: 286, z: -140 },
  },
  {
    id: "itana",
    name: "Itana",
    subtitle: "Star Temple Highlands",
    biome: "highland",
    x: -20,
    z: -230,
    radius: 86,
    peakHeight: 23,
    peakOffset: { x: 0, z: -22 },
    harborAngle: 1.55, // South facing central sea
    plazaOffset: { x: 0, z: 14 },
    shrineOffset: { x: 0, z: -18 },
    shrineName: "Star Temple",
    elderName: "Behique Boinayel",
    lore: "Sacred astronomical sanctuary ringed by carved monoliths where ancestral Hupia drift beneath the stars.",
    bossId: "boss_toribio",
    bossName: "Fray Toribio",
    bossTitle: "Inquisitor-Alchemist",
    bossKind: "inquisitor",
    canLiberate: true,
    seed: 404,
    fastTravel: { x: -20, z: -202 },
  },
  {
    id: "itabo",
    name: "Itabo",
    subtitle: "Valley of the Sun",
    biome: "lagoon",
    x: -300,
    z: -115,
    radius: 88,
    peakHeight: 19,
    peakOffset: { x: -28, z: -22 },
    harborAngle: 0.45,
    plazaOffset: { x: 10, z: 8 },
    shrineOffset: { x: -24, z: -20 },
    shrineName: "Sun Court",
    elderName: "Elder Ina",
    lore: "A sheltered emerald lagoon of wild guava groves, sea turtles, and sunlit coral shoals.",
    bossId: "boss_herrera",
    bossName: "Capitán Herrera",
    bossTitle: "Slaver of the Western Reach",
    bossKind: "captain",
    canLiberate: true,
    seed: 505,
    fastTravel: { x: -280, z: -102 },
  },
  {
    id: "fuerte_hierro",
    name: "Fuerte Hierro",
    subtitle: "The Invader Citadel",
    biome: "fortress",
    x: 40,
    z: -465,
    radius: 94,
    peakHeight: 14,
    peakOffset: { x: 0, z: -18 },
    harborAngle: 1.57, // South
    plazaOffset: { x: 0, z: 0 },
    shrineOffset: { x: 0, z: -34 },
    shrineName: "Captive Zemí Vault",
    elderName: "Freed Captive",
    lore: "The massive coral-limestone fortress of Governor-General Valderrama, bristling with cannons and anchored war-galleons.",
    bossId: "boss_valderrama",
    bossName: "Don Rodrigo de Valderrama",
    bossTitle: "Governor-General of the Armada",
    bossKind: "governor",
    canLiberate: true,
    seed: 606,
    fastTravel: { x: 40, z: -418 },
  },
  {
    id: "coabey",
    name: "Coabey",
    subtitle: "Volcanic Isle of Ancestors",
    biome: "volcano",
    x: -435,
    z: 215,
    radius: 104,
    peakHeight: 46,
    peakOffset: { x: -16, z: 12 },
    harborAngle: -0.25, // East toward Aroa-Yara
    plazaOffset: { x: 34, z: -8 },
    shrineOffset: { x: -14, z: 10 },
    shrineName: "Cueva de Atabey",
    elderName: "Spirit Voice",
    lore: "A smoking obsidian volcano crowned by tempest clouds, home to Maboya fiends and Guabancex's Herald.",
    bossId: "boss_guabancex",
    bossName: "Guabancex's Herald",
    bossTitle: "Avatar of the Hurakán",
    bossKind: "serpent",
    canLiberate: false,
    seed: 707,
    fastTravel: { x: -382, z: 204 },
  },
];

export interface SkerryDef {
  x: number;
  z: number;
  r: number;
  h: number;
  hasChest?: boolean;
  seed: number;
}

export const SKERRIES: SkerryDef[] = [
  { x: 24, z: 42, r: 26, h: 9.5, hasChest: true, seed: 11 },
  { x: -75, z: -30, r: 22, h: 7.5, hasChest: true, seed: 12 },
  { x: 112, z: -58, r: 24, h: 11, hasChest: true, seed: 13 },
  { x: -200, z: 18, r: 19, h: 8, seed: 14 },
  { x: 165, z: 295, r: 30, h: 13, hasChest: true, seed: 15 },
  { x: -30, z: 330, r: 25, h: 10, seed: 16 },
  { x: 390, z: 45, r: 28, h: 14, hasChest: true, seed: 17 },
  { x: 215, z: -340, r: 26, h: 12, hasChest: true, seed: 18 },
  { x: -195, z: -325, r: 28, h: 13, hasChest: true, seed: 19 },
  { x: -460, z: -20, r: 24, h: 11, seed: 20 },
  { x: -310, z: 395, r: 26, h: 12, seed: 21 },
  { x: 470, z: -290, r: 25, h: 15, seed: 22 },
];

export const ISLAND_MAP: Record<string, IslandDef> = Object.fromEntries(ISLANDS.map((i) => [i.id, i]));

export function islandPierPos(isl: IslandDef): { x: number; z: number; yaw: number } {
  const dist = isl.radius * 0.78;
  const x = isl.x + Math.cos(isl.harborAngle) * dist;
  const z = isl.z + Math.sin(isl.harborAngle) * dist;
  // yaw pointing outward into the sea (matching Three.js -Z forward)
  const yaw = Math.atan2(Math.cos(isl.harborAngle), -Math.sin(isl.harborAngle));
  return { x, z, yaw };
}

export function islandHeight(isl: IslandDef, x: number, z: number): number {
  const dx = x - isl.x;
  const dz = z - isl.z;
  const r = Math.hypot(dx, dz);
  if (r > isl.radius * 1.45) return -12;

  const ang = Math.atan2(dz, dx);
  const wobble =
    1 +
    0.11 * Math.sin(ang * 3 + isl.seed) +
    0.07 * Math.cos(ang * 5 - isl.seed * 0.7) +
    0.08 * fbm(x * 0.018 + isl.seed, z * 0.018, 3);

  const nr = r / (isl.radius * wobble);
  if (nr >= 1.38) return -12;

  // Base coastal shelf: smooth sandy beach dropping into turquoise shallows
  let h = lerp(3.4, -10.5, smoothstep(0.62, 1.32, nr));

  // Interior gentle rolling elevation
  const interior = 1 - smoothstep(0.25, 0.85, nr);
  const n = fbm(x * 0.025 + isl.seed * 3.1, z * 0.025 - isl.seed * 1.7, 4);
  h += interior * (2.6 + n * 3.2);

  // Peak / ridge / volcano / fortress plateau
  const px = dx - isl.peakOffset.x;
  const pz = dz - isl.peakOffset.z;
  const pr = Math.hypot(px, pz);

  if (isl.biome === "volcano") {
    const cone = Math.max(0, 1 - pr / (isl.radius * 0.78));
    h += Math.pow(cone, 1.25) * isl.peakHeight;
    // Caldera depression at summit with walkable rim
    const crater = 1 - smoothstep(8, 22, pr);
    h -= crater * 14;
    // Keep eastern landing plateau smooth
    const lx = dx - isl.plazaOffset.x;
    const lz = dz - isl.plazaOffset.z;
    const lr = Math.hypot(lx, lz);
    h = lerp(h, 3.2, 1 - smoothstep(10, 28, lr));
  } else if (isl.biome === "fortress") {
    // Broad flat stone-bastion plateau for Fuerte Hierro
    const plateau = 1 - smoothstep(32, 62, r);
    h = lerp(h, 4.4, plateau);
    // Slight northern keep terrace
    const keepR = Math.hypot(dx, dz + 28);
    h = lerp(h, 6.2, 1 - smoothstep(12, 24, keepR));
  } else if (isl.biome === "cliff") {
    const ridge = Math.max(0, 1 - pr / (isl.radius * 0.68));
    h += Math.pow(ridge, 1.15) * isl.peakHeight;
    // Terraced steps on eastern side
    if (h > 4.5 && h < 19) {
      h = Math.floor(h / 3.2) * 3.2 + smoothstep(0, 1, (h % 3.2) / 3.2) * 2.2;
    }
  } else {
    const hill = Math.max(0, 1 - pr / (isl.radius * 0.62));
    h += Math.pow(hill, 1.45) * isl.peakHeight;
  }

  // Flatten plaza / town center nicely so buildings sit flush
  const plx = dx - isl.plazaOffset.x;
  const plz = dz - isl.plazaOffset.z;
  const plr = Math.hypot(plx, plz);
  const plazaRadius = isl.biome === "capital" ? 42 : 24;
  const plazaTarget = isl.biome === "fortress" ? 4.4 : 2.85;
  h = lerp(h, plazaTarget, 1 - smoothstep(plazaRadius * 0.55, plazaRadius * 1.18, plr));

  // Flatten shrine terrace
  const sx = dx - isl.shrineOffset.x;
  const sz = dz - isl.shrineOffset.z;
  const sr = Math.hypot(sx, sz);
  const shrineTarget = isl.biome === "volcano" ? 26 : isl.biome === "fortress" ? 6.2 : 10.5;
  if (isl.biome !== "volcano") {
    h = lerp(h, shrineTarget, 1 - smoothstep(9, 20, sr));
  }

  // Carve smooth gentle beach & harbor cove along harborAngle
  const hDiff = Math.abs(angleDelta(ang, isl.harborAngle));
  if (hDiff < 0.58) {
    const coveMask = (1 - smoothstep(0.18, 0.58, hDiff)) * smoothstep(0.45, 0.88, nr);
    const beachSlope = lerp(2.2, -3.2, smoothstep(0.56, 1.04, nr));
    h = lerp(h, beachSlope, coveMask * 0.85);
  }

  // Lagoon inlet for Itabo
  if (isl.biome === "lagoon") {
    const lagR = Math.hypot(dx - 38, dz - 16);
    h = lerp(h, -1.6, (1 - smoothstep(10, 26, lagR)) * 0.85);
  }

  // Smooth walkable ramp from plaza to shrine
  const t = clamp(
    ((dx - isl.plazaOffset.x) * (isl.shrineOffset.x - isl.plazaOffset.x) +
      (dz - isl.plazaOffset.z) * (isl.shrineOffset.z - isl.plazaOffset.z)) /
      Math.max(1, (isl.shrineOffset.x - isl.plazaOffset.x) ** 2 + (isl.shrineOffset.z - isl.plazaOffset.z) ** 2),
    0,
    1
  );
  const rx = lerp(isl.plazaOffset.x, isl.shrineOffset.x, t);
  const rz = lerp(isl.plazaOffset.z, isl.shrineOffset.z, t);
  const rDist = Math.hypot(dx - rx, dz - rz);
  if (rDist < 8.5 && isl.biome !== "volcano") {
    const rampH = lerp(plazaTarget, shrineTarget, smoothstep(0.05, 0.95, t));
    h = lerp(h, rampH, (1 - smoothstep(3.5, 8.5, rDist)) * 0.82);
  }

  return h;
}

export function getHeight(x: number, z: number): number {
  let h = -10.5;
  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    const maxR = isl.radius * 1.45;
    if (Math.abs(x - isl.x) > maxR || Math.abs(z - isl.z) > maxR) continue;
    const ih = islandHeight(isl, x, z);
    if (ih > h) h = ih;
  }
  for (let i = 0; i < SKERRIES.length; i++) {
    const s = SKERRIES[i];
    const d = Math.hypot(x - s.x, z - s.z);
    if (d > s.r * 1.6) continue;
    const n = fbm(x * 0.08 + s.seed, z * 0.08, 2) * 0.25;
    const k = 1 - smoothstep(0.15, 1.35, d / s.r + n);
    const sh = -9 + k * (s.h + 9);
    if (sh > h) h = sh;
  }
  return h;
}

export function getSlope(x: number, z: number): { dx: number; dz: number; steep: number } {
  const e = 0.8;
  const hx = getHeight(x + e, z) - getHeight(x - e, z);
  const hz = getHeight(x, z + e) - getHeight(x, z - e);
  const dx = hx / (2 * e);
  const dz = hz / (2 * e);
  return { dx, dz, steep: Math.hypot(dx, dz) };
}

export function findRegion(x: number, z: number): IslandDef | null {
  for (const isl of ISLANDS) {
    if (Math.hypot(x - isl.x, z - isl.z) < isl.radius * 1.18) return isl;
  }
  return null;
}

export function isPath(isl: IslandDef, x: number, z: number): number {
  const dx = x - isl.x;
  const dz = z - isl.z;
  const segDist = (ax: number, az: number, bx: number, bz: number) => {
    const vx = bx - ax;
    const vz = bz - az;
    const t = clamp(((dx - ax) * vx + (dz - az) * vz) / Math.max(1, vx * vx + vz * vz), 0, 1);
    return Math.hypot(dx - (ax + vx * t), dz - (az + vz * t));
  };
  const pierX = Math.cos(isl.harborAngle) * isl.radius * 0.72;
  const pierZ = Math.sin(isl.harborAngle) * isl.radius * 0.72;
  const d1 = segDist(isl.plazaOffset.x, isl.plazaOffset.z, pierX, pierZ);
  const d2 = segDist(isl.plazaOffset.x, isl.plazaOffset.z, isl.shrineOffset.x, isl.shrineOffset.z);
  const dPlaza = Math.hypot(dx - isl.plazaOffset.x, dz - isl.plazaOffset.z);
  const pR = isl.biome === "capital" ? 17 : 10;
  return Math.max(
    1 - smoothstep(2.2, 5.2, Math.min(d1, d2)),
    1 - smoothstep(pR * 0.75, pR * 1.15, dPlaza)
  );
}
