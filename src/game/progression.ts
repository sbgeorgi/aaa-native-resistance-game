// Progression, area-level and balance numbers (SPEC2 §3, §5, §6.2, §15.1). Pure: imports nothing.
// Lead resolutions applied here: C2 (MISSION_XP_MULT), H2 (ANCESTRAL_MIN_ILVL 60), H3 (level term min(al,60)),
// H4 (bands in tools/progression-check.cjs), H5 (courts step instead of +140), M2 (pity 300), M3 (magic find cap 60),
// M12 (expected-gear arrays regenerated: running max, then linear interpolation between gate points).

export const LEVEL_CAP = 60 as const
export const AL_CAP = 70 as const
export const ILVL_CAP = 73 as const
export const ANCESTRAL_MIN_ILVL = 60 as const // Ancestral rarity gate and Greater (tier 8) affix gate
export const MAGIC_FIND_CAP = 60 as const
export const K_GEAR = 0.93 as const // share of the expected-gear table a character on the curve really wears (tools/progression-sim.cjs gear)
export const WEAPON_ILVL_SCALE = 0.008 as const // weapon power grows this much a level above item level 1 (items/stats.ts weaponPower)
export const MISSION_XP_MULT = 5 as const // C2 tuning knob: 4 ended the campaign at L24, 5 lands L26 (target L25-30)
export const REFERENCE_POWER = 42 as const // expected-strike base = Macana power (catalog weapons[1].power)
const STRIKE_LEVEL_PER = 0.075 as const // combat.ts:536 per-level strike term
const HP_BASE = 120 as const // journey.ts:40 naked maxHp at level 1
const HP_PER_LEVEL = 18 as const
const HP_PER_COURT = 20 as const // courts term: ×20 hp each (lead H5)

type Act = 0 | 1 | 2 | 3 | 4
type Kind = 'foot' | 'elite' | 'boss'

// ---------- XP curve (§3.1) ----------
export function xpToNext(level: number): number {
  if (level >= LEVEL_CAP) return Infinity // at the cap the HUD and journey still call this; never throw
  return level < 30 ? 120 + (level - 1) * 95 : Math.round(2875 * 1.04 ** (level - 30))
}

export function cumXp(level: number): number {
  let total = 0
  for (let l = 1; l < level; l++) total += xpToNext(l)
  return total
}

export function levelForXp(total: number): number {
  let level = 1
  while (level < LEVEL_CAP && total >= cumXp(level + 1)) level++
  return level
}

// ---------- kill XP and overlevel (§3.5) ----------
export function overlevelMult(level: number, al: number): number {
  const d = level - al
  if (d <= 3) return 1
  if (d <= 6) return 0.5
  return 0.1
}

export function killXp(al: number, kind: 'foot' | 'boat' | 'boss'): number {
  const k = kind === 'foot' ? 6 : kind === 'boat' ? 11 : 14
  const floor = kind === 'foot' ? 30 : kind === 'boat' ? 55 : 70
  return Math.max(floor, k * (al + 2))
}

// ---------- missions (§3.2, §3.3; tables.json missions, AL = ML except P-1/P-2 = 1) ----------
// lv0 / lv: player level at the mission's start under 0.16 (its curve, mission XP, 30/55/70 kill XP) and under 0.17 (budget XP,
// killXp). tools/progression-check.cjs recomputes both from missions.ts and fails when they drift (story scaling reads them).
const MISSION_RAW: readonly { id: string; act: Act; liveXp: number; al: number; lv0: number; lv: number }[] = [
  { id: 'P-1', act: 0, liveXp: 0, al: 1, lv0: 1, lv: 1 },
  { id: 'P-2', act: 0, liveXp: 0, al: 1, lv0: 1, lv: 1 },
  { id: 'P-3', act: 0, liveXp: 60, al: 3, lv0: 1, lv: 1 },
  { id: '1-1', act: 1, liveXp: 60, al: 4, lv0: 2, lv: 3 },
  { id: '1-2', act: 1, liveXp: 25, al: 4, lv0: 2, lv: 4 },
  { id: '1-3', act: 1, liveXp: 80, al: 5, lv0: 2, lv: 4 },
  { id: '1-4', act: 1, liveXp: 100, al: 5, lv0: 3, lv: 5 },
  { id: '1-5', act: 1, liveXp: 140, al: 6, lv0: 3, lv: 6 },
  { id: '1-6', act: 1, liveXp: 120, al: 7, lv0: 4, lv: 8 },
  { id: '1-7', act: 1, liveXp: 160, al: 8, lv0: 5, lv: 9 },
  { id: '1-8', act: 1, liveXp: 40, al: 8, lv0: 5, lv: 10 },
  { id: '1-9', act: 1, liveXp: 100, al: 8, lv0: 5, lv: 10 },
  { id: '2-1', act: 2, liveXp: 120, al: 9, lv0: 6, lv: 11 },
  { id: '2-2', act: 2, liveXp: 180, al: 10, lv0: 6, lv: 11 },
  { id: '2-3', act: 2, liveXp: 120, al: 11, lv0: 6, lv: 12 },
  { id: '2-4', act: 2, liveXp: 45, al: 11, lv0: 6, lv: 13 },
  { id: '2-5', act: 2, liveXp: 200, al: 12, lv0: 7, lv: 13 },
  { id: '2-6', act: 2, liveXp: 240, al: 13, lv0: 7, lv: 14 },
  { id: '2-7', act: 2, liveXp: 160, al: 14, lv0: 7, lv: 15 },
  { id: '2-8', act: 2, liveXp: 90, al: 14, lv0: 8, lv: 15 },
  { id: '2-9', act: 2, liveXp: 260, al: 15, lv0: 8, lv: 16 },
  { id: '3-1', act: 3, liveXp: 180, al: 16, lv0: 8, lv: 17 },
  { id: '3-2', act: 3, liveXp: 220, al: 17, lv0: 9, lv: 17 },
  { id: '3-3', act: 3, liveXp: 320, al: 18, lv0: 9, lv: 18 },
  { id: '3-4', act: 3, liveXp: 260, al: 19, lv0: 9, lv: 19 },
  { id: '3-5', act: 3, liveXp: 120, al: 19, lv0: 10, lv: 20 },
  { id: '3-6', act: 3, liveXp: 220, al: 20, lv0: 10, lv: 20 },
  { id: '3-7', act: 3, liveXp: 400, al: 21, lv0: 10, lv: 21 },
  { id: '3-8', act: 3, liveXp: 50, al: 21, lv0: 10, lv: 22 },
  { id: '4-1', act: 4, liveXp: 300, al: 22, lv0: 10, lv: 22 },
  { id: '4-2', act: 4, liveXp: 100, al: 22, lv0: 11, lv: 23 },
  { id: '4-3', act: 4, liveXp: 300, al: 23, lv0: 11, lv: 23 },
  { id: '4-4', act: 4, liveXp: 0, al: 23, lv0: 11, lv: 24 },
  { id: '4-5', act: 4, liveXp: 600, al: 25, lv0: 11, lv: 24 },
  { id: '4-6', act: 4, liveXp: 0, al: 25, lv0: 12, lv: 26 },
]

export const MISSION_TABLE: readonly { id: string; act: Act; liveXp: number; budgetXp: number; al: number; lv0: number; lv: number }[] =
  MISSION_RAW.map((m) => ({ ...m, budgetXp: m.liveXp * MISSION_XP_MULT }))

const actBudget = (a: Act) => MISSION_TABLE.filter((m) => m.act === a).reduce((s, m) => s + m.budgetXp, 0)
export const ACT_BUDGET: Record<Act, number> = { 0: actBudget(0), 1: actBudget(1), 2: actBudget(2), 3: actBudget(3), 4: actBudget(4) }
export const missionBudgetTotal = MISSION_TABLE.reduce((s, m) => s + m.budgetXp, 0)

export function missionAl(id: string): number {
  const row = MISSION_TABLE.find((m) => m.id === id)
  if (!row) throw new Error(`missionAl: unknown mission ${id}`)
  return row.al
}

export const storyMult = (act: Act): number => [1, 1, 1.25, 1.5, 1.75][act] // combat.ts:202-211 (story foes only)
export const STORY_AL = 25 as const // the highest mission AL; above it foes use the §5.2 endgame scaling

// 0.26: the story follows a hero who grew in the open world. The AL a hero of this level is due on the 0.17 curve, never under the mission's own
export function storyAl(id: string, level: number): number {
  return MISSION_TABLE.reduce((al, m) => (m.lv <= level ? Math.max(al, m.al) : al), missionAl(id))
}

// ---------- Tide tiers (§3.4) ----------
export const TIDE_TIERS: readonly { id: 0 | 1 | 2 | 3; name: 'Calm' | 'Rising' | 'Storm' | 'Abyssal'; base: number; trialBoss: string; unlockFlag: string | null }[] = [
  { id: 0, name: 'Calm', base: 1, trialBoss: '', unlockFlag: null },
  { id: 1, name: 'Rising', base: 26, trialBoss: 'The Ash Warden', unlockFlag: 'campaign_complete' },
  { id: 2, name: 'Storm', base: 41, trialBoss: 'Captain Ibarra', unlockFlag: 'tide_trial_rising' },
  { id: 3, name: 'Abyssal', base: 56, trialBoss: 'Governor Valderrama', unlockFlag: 'tide_trial_storm' },
]

// Site offset is 2*siteIndex for the sites in tables.json expeditionAL. Sites 15-17 are not defined (SPEC2 M13, open).
export function expeditionAl(tier: 0 | 1 | 2 | 3, siteIndex: number, depth: number): number {
  return Math.min(AL_CAP, TIDE_TIERS[tier].base + 2 * siteIndex + depth)
}

// ---------- drops (§6.2) ----------
export const DROP_CHANCE = { foot: 0.24, elite: 0.85, boss: 1 } as const
// Foot kills drop more while the character is new (level < 5) and less once the Tide tiers start (AL 26+, where a kill is cheap)
export function dropChance(kind: Kind, al: number, level: number): number {
  if (kind !== 'foot') return DROP_CHANCE[kind]
  return level < 5 ? 0.4 : al >= 26 ? 0.1 : DROP_CHANCE.foot
}
export const CURRENCY_CHANCE = { foot: 0.05, elite: 0.28, boss: 0.9 } as const
export const RARITY_WEIGHT = { normal: 1000, magic: 340, rare: 110, set: 11, unique: 9, ancestral: 1 } as const
export const TIER_MULT = { foot: 1, elite: 3, boss: 8 } as const
// 0.19: a legendary is a rare that also carries an aspect. It is a sub-roll of the rare weight, so the table above is unchanged:
// a rolled rare at ilvl >= LEGENDARY_MIN_ILVL becomes legendary with this chance (magic find multiplies it, capped like the weights).
export const LEGENDARY_MIN_ILVL = 6 as const
export const LEGENDARY_CHANCE = { foot: 0.1, elite: 0.22, boss: 0.42 } as const
// 0.24: a Mythic is a unique def with mythic: true. Its weight sits next to the unique weight on boss kills in band E3 at ilvl 60+ only (before TIER_MULT).
export const MYTHIC_WEIGHT = 10 as const
// Kills (or drops) without a hit that force one. Index = pityGroup(band): story, Rising, Storm and Abyssal. ancestral and mythic do not vary.
export const PITY = { legendary: [14, 20, 20], set: [90, 140, 140], unique: [110, 160, 220], ancestral: 10, mythic: 60 } as const
export const PITY_UNIQUE_HEAD_START = 0.2 as const // a new save starts the unique counter at this share of the story threshold

// ---------- bands (0.24): the area level decides how rich a kill is. Edges match MISSION_TABLE and TIDE_TIERS ----------
export type Band = 'P' | 'A1' | 'A2' | 'A3' | 'A4' | 'E1' | 'E2' | 'E3'
export function bandOf(al: number): Band {
  return al <= 3 ? 'P' : al <= 8 ? 'A1' : al <= 15 ? 'A2' : al <= 21 ? 'A3' : al <= 25 ? 'A4' : al <= 40 ? 'E1' : al <= 55 ? 'E2' : 'E3'
}
export const pityGroup = (band: Band): 0 | 1 | 2 => (band === 'E1' ? 1 : band === 'E2' || band === 'E3' ? 2 : 0)
type RarityRow = Readonly<Record<'normal' | 'magic' | 'rare' | 'set' | 'unique' | 'ancestral', number>>
export const BAND_MULT: Readonly<Record<Band, RarityRow>> = {
  P: { normal: 1, magic: 1, rare: 1, set: 1, unique: 1, ancestral: 0 },
  A1: { normal: 0.8, magic: 1, rare: 1.3, set: 1.2, unique: 1.2, ancestral: 0 },
  A2: { normal: 0.6, magic: 1, rare: 1.6, set: 1.6, unique: 1.5, ancestral: 0 },
  A3: { normal: 0.45, magic: 0.8, rare: 1.9, set: 2, unique: 1.9, ancestral: 0 },
  A4: { normal: 0.35, magic: 0.8, rare: 2.2, set: 2.4, unique: 2.2, ancestral: 0 },
  E1: { normal: 0, magic: 0.8, rare: 2.6, set: 1.8, unique: 1.6, ancestral: 0 },
  E2: { normal: 0, magic: 0.8, rare: 3, set: 1.8, unique: 1.4, ancestral: 0 },
  E3: { normal: 0, magic: 0.8, rare: 3.4, set: 1.8, unique: 1.2, ancestral: 1.5 },
}

// ---------- currency (0.24): the currency roll (CURRENCY_CHANCE) picks its id by weight, gated by area level ----------
// 0.24 wave 2: orb_divine (weight 1.5, AL 20+) joins with the Divine craft. sigil_shard left the pool: the salvage bonus of sets and uniques
// pays the shards the Polish craft spends (spec 4.4).
export const CURRENCY_WEIGHT = {
  orb_transmute: 30, orb_augment: 24, orb_alchemy: 14, orb_regal: 8, orb_exalt: 5, orb_chaos: 4, orb_annul: 3, orb_scour: 3, orb_divine: 1.5, orb_ancestral: 0.5,
} as const
export const CURRENCY_MIN_AL: Readonly<Record<string, number>> = { orb_exalt: 12, orb_annul: 12, orb_chaos: 16, orb_divine: 20 }
export function pickCurrency(al: number, ilvl: number, rng: () => number): string {
  const rows: [string, number][] = Object.entries(CURRENCY_WEIGHT)
  const open = rows.filter(([id]) => al >= (CURRENCY_MIN_AL[id] ?? 0) && (id !== 'orb_ancestral' || ilvl >= ANCESTRAL_MIN_ILVL))
  let x = rng() * open.reduce((s, [, w]) => s + w, 0)
  for (const [id, w] of open) { x -= w; if (x < 0) return id }
  return open[open.length - 1][0]
}
// 0.19: each socket an item's slot could hold appears on a drop independently with this chance (empty sockets; gems come from the forge)
export const SOCKET_CHANCE = { foot: 0.14, elite: 0.22, boss: 0.32 } as const

// Weights per rarity for one kill. Normal is untiered; magic/rare/set/unique/ancestral scale by TIER_MULT.
// Boss is rare-or-better (normal and magic weight 0). Magic find multiplies set, unique, ancestral only, capped at 1.6x.
// Reproduces tables.json rarityDrop (foot_mf0, elite_mf0, boss_mf0_rareplus).
// 0.24: band (optional; absent = every multiplier 1, the 0.23 table) scales each RARITY_WEIGHT first. mythic is its own weight, 0 outside
// boss kills in E3 at ilvl 60+; a caller with no Mythic def rolls it as a plain unique.
export function rarityWeights(kind: Kind, magicFind: number, ilvl: number, band?: Band): Record<'normal' | 'magic' | 'rare' | 'set' | 'unique' | 'ancestral' | 'mythic', number> {
  const mf = Math.min(Math.max(magicFind, 0), MAGIC_FIND_CAP)
  const mfMult = Math.min(1.6, 1 + mf / 100)
  const t = TIER_MULT[kind]
  const boss = kind === 'boss'
  const b: RarityRow = band ? BAND_MULT[band] : { normal: 1, magic: 1, rare: 1, set: 1, unique: 1, ancestral: 1 }
  return {
    normal: boss ? 0 : RARITY_WEIGHT.normal * b.normal,
    magic: boss ? 0 : RARITY_WEIGHT.magic * t * b.magic,
    rare: RARITY_WEIGHT.rare * t * b.rare,
    set: RARITY_WEIGHT.set * t * mfMult * b.set,
    unique: RARITY_WEIGHT.unique * t * mfMult * b.unique,
    ancestral: ilvl >= ANCESTRAL_MIN_ILVL ? RARITY_WEIGHT.ancestral * t * mfMult * b.ancestral : 0,
    mythic: boss && band === 'E3' && ilvl >= ANCESTRAL_MIN_ILVL ? MYTHIC_WEIGHT * t * mfMult : 0,
  }
}

// ---------- expected gear and enemy scaling (§5.2) ----------
// tables.json gearExpectByIlvl, index = ilvl-1, regenerated per lead M12 (running max, then linear between gates 1,6,12,20,30,42,56,70).
// Deliberate M12 smoothing: between gates the table sits above what a full rare set rolls (review: AL41 dmgInc 65.4 vs 50.8,
// lifeInc 90.3 vs 72.2, about +10% strike), so foes between gates are tuned for slightly better gear; at the gates it matches.
export const EXPECTED_GEAR_DMG_INC: readonly number[] = [12.61, 13.92, 15.23, 16.55, 17.86, 19.17, 20.7, 22.22, 23.75, 25.28, 26.8, 28.33, 29.58, 30.84, 32.09, 33.35, 34.6, 35.85, 37.11, 38.36, 39.72, 41.08, 42.45, 43.81, 45.17, 46.53, 47.89, 49.26, 50.62, 51.98, 53.2, 54.42, 55.65, 56.87, 58.09, 59.31, 60.53, 61.75, 62.98, 64.2, 65.42, 66.64, 67.86, 69.07, 70.29, 71.5, 72.72, 73.93, 75.15, 76.36, 77.58, 78.79, 80.01, 81.22, 82.44, 83.65, 83.9, 84.15, 84.4, 84.65, 84.9, 85.15, 85.4, 85.65, 85.9, 86.15, 86.4, 86.65, 86.9, 87.15]
export const EXPECTED_GEAR_LIFE_INC: readonly number[] = [17.18, 19.14, 21.1, 23.06, 25.02, 26.98, 29.16, 31.34, 33.52, 35.69, 37.87, 40.05, 41.72, 43.38, 45.04, 46.71, 48.38, 50.04, 51.71, 53.37, 55.05, 56.74, 58.42, 60.11, 61.79, 63.47, 65.16, 66.84, 68.53, 70.21, 72.04, 73.86, 75.69, 77.51, 79.33, 81.16, 82.99, 84.81, 86.64, 88.46, 90.29, 92.11, 94, 95.9, 97.79, 99.69, 101.58, 103.48, 105.37, 107.26, 109.16, 111.05, 112.95, 114.84, 116.74, 118.63, 118.87, 119.11, 119.35, 119.59, 119.83, 120.07, 120.31, 120.55, 120.79, 121.03, 121.27, 121.51, 121.75, 121.99]

const clampAl = (al: number) => Math.min(AL_CAP, Math.max(1, Math.round(al)))

// Pure strike term shared by the day-one check and expectedStrike (combat.ts:534-536 level term).
export function strikeBase(power: number, level: number): number {
  return power * (1 + STRIKE_LEVEL_PER * (level - 1))
}

// 0.24: weapons grow with item level, so a character on the curve (weapon at item level = AL) hits W(al) harder than at AL 1, and the
// foes follow. K_GEAR is the share of the expected-gear table a character really wears (the sim's gear section fits it).
const weaponLevelMult = (a: number) => 1 + WEAPON_ILVL_SCALE * (a - 1)
export function expectedStrike(al: number): number {
  const a = clampAl(al)
  return strikeBase(REFERENCE_POWER, Math.min(a, LEVEL_CAP)) * (1 + (K_GEAR * EXPECTED_GEAR_DMG_INC[a - 1]) / 100) * weaponLevelMult(a)
}
// Attribute points are derived from level (items/stats.ts attrPointsTotal); path points likewise, one a level after the first
export const pathPointsTotal = (level: number): number => Math.max(0, level - 1)

// Courts term (lead H5): 0 below AL10, 2 from AL10, 4 from AL15, 7 from AL20.
export function courtsAt(al: number): number {
  const a = clampAl(al)
  return a >= 20 ? 7 : a >= 15 ? 4 : a >= 10 ? 2 : 0
}

export function expectedMaxHp(al: number): number {
  const a = clampAl(al)
  const lvl = Math.min(a, LEVEL_CAP)
  return (HP_BASE + (lvl - 1) * HP_PER_LEVEL + courtsAt(a) * HP_PER_COURT) * (1 + (K_GEAR * EXPECTED_GEAR_LIFE_INC[a - 1]) / 100)
}

// Story foes (AL <= STORY_AL; §5.1, lead C3/H6). 0.17 levels the player about twice as fast as 0.16, so each mission's foes get
// the 0.16 act multiplier times how much stronger the naked 0.17 player is than the 0.16 player at that mission's start: the strike
// ratio for hp, the life ratio for power. Strikes-to-kill and hits-to-die then stay at their 0.16 values (progression-check, ±25%).
// Bosses keep the 0.16 rule (hp without the act multiplier). Gear the story drops is on top, as in 0.16 weapons were.
const nakedLife = (level: number, al: number) => HP_BASE + (level - 1) * HP_PER_LEVEL + courtsAt(al) * HP_PER_COURT
export function storyFoeScale(al: number): { hp: number; bossHp: number; power: number } {
  const a = clampAl(al)
  const m = MISSION_TABLE.find((r) => r.al >= a) ?? MISSION_TABLE[MISSION_TABLE.length - 1]
  const strike = strikeBase(1, m.lv) / strikeBase(1, m.lv0)
  return { hp: storyMult(m.act) * strike, bossHp: strike, power: (storyMult(m.act) * nakedLife(m.lv, a)) / nakedLife(m.lv0, a) }
}

// Endgame (AL > STORY_AL). Hits-to-die = M(AL)/power is M(1)/(base x k) at every AL, so k per kind puts every catalog foe inside the
// §5.2 bands (foot 15-30, elite 12-20, boss 10-16 with the boss power 19). Captain Vela's 220 hp measured 3.96 strikes in the sim,
// under the boss band's 4, so endgame bosses start from at least 260 (story hp untouched).
const ENDGAME_POWER_MULT = { foot: 0.535, elite: 0.45, boss: 0.6 } as const
const ENDGAME_BOSS_HP_MIN = 260
export function foeHp(base: number, kind: 'foot' | 'elite' | 'boss', al: number): number {
  const kindMult = kind === 'elite' ? 2 : 1
  const b = kind === 'boss' && al > STORY_AL ? Math.max(base, ENDGAME_BOSS_HP_MIN) : base
  return Math.round((b * kindMult * expectedStrike(al)) / expectedStrike(1))
}

export function foePower(base: number, al: number, kind: 'foot' | 'elite' | 'boss' = 'foot'): number {
  const k = al > STORY_AL ? ENDGAME_POWER_MULT[kind] : 1
  return Math.round((base * k * expectedMaxHp(al)) / expectedMaxHp(1))
}
