// Progression, area-level and balance numbers (SPEC2 §3, §5, §6.2, §15.1). Pure: imports nothing.
// Lead resolutions applied here: C2 (MISSION_XP_MULT), H2 (ANCESTRAL_MIN_ILVL 60), H3 (level term min(al,60)),
// H4 (bands in tools/progression-check.cjs), H5 (courts step instead of +140), M2 (pity 300), M3 (magic find cap 60),
// M12 (expected-gear arrays regenerated: running max, then linear interpolation between gate points).

export const LEVEL_CAP = 60 as const
export const AL_CAP = 70 as const
export const ILVL_CAP = 73 as const
export const ANCESTRAL_MIN_ILVL = 60 as const // Ancestral rarity gate and Greater (tier 8) affix gate
export const MAGIC_FIND_CAP = 60 as const
export const PITY_UNIQUE_KILLS = 300 as const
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
export const DROP_CHANCE = { foot: 0.32, elite: 0.78, boss: 1 } as const
export const CURRENCY_CHANCE = { foot: 0.05, elite: 0.28, boss: 0.9 } as const
export const RARITY_WEIGHT = { normal: 1000, magic: 340, rare: 110, set: 11, unique: 9, ancestral: 1 } as const
export const TIER_MULT = { foot: 1, elite: 3, boss: 8 } as const
// 0.19: a legendary is a rare that also carries an aspect. It is a sub-roll of the rare weight, so the table above is unchanged:
// a rolled rare at ilvl >= LEGENDARY_MIN_ILVL becomes legendary with this chance (magic find multiplies it, capped like the weights).
export const LEGENDARY_MIN_ILVL = 12 as const
export const LEGENDARY_CHANCE = { foot: 0.12, elite: 0.22, boss: 0.4 } as const
// 0.19: each socket an item's slot could hold appears on a drop independently with this chance (empty sockets; gems come from the forge)
export const SOCKET_CHANCE = { foot: 0.14, elite: 0.22, boss: 0.32 } as const

// Weights per rarity for one kill. Normal is untiered; magic/rare/set/unique/ancestral scale by TIER_MULT.
// Boss is rare-or-better (normal and magic weight 0). Magic find multiplies set, unique, ancestral only, capped at 1.6x.
// Reproduces tables.json rarityDrop (foot_mf0, elite_mf0, boss_mf0_rareplus).
export function rarityWeights(kind: Kind, magicFind: number, ilvl: number): Record<'normal' | 'magic' | 'rare' | 'set' | 'unique' | 'ancestral', number> {
  const mf = Math.min(Math.max(magicFind, 0), MAGIC_FIND_CAP)
  const mfMult = Math.min(1.6, 1 + mf / 100)
  const t = TIER_MULT[kind]
  const boss = kind === 'boss'
  return {
    normal: boss ? 0 : RARITY_WEIGHT.normal,
    magic: boss ? 0 : RARITY_WEIGHT.magic * t,
    rare: RARITY_WEIGHT.rare * t,
    set: RARITY_WEIGHT.set * t * mfMult,
    unique: RARITY_WEIGHT.unique * t * mfMult,
    ancestral: ilvl >= ANCESTRAL_MIN_ILVL ? RARITY_WEIGHT.ancestral * t * mfMult : 0,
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

export function expectedStrike(al: number): number {
  const a = clampAl(al)
  return strikeBase(REFERENCE_POWER, Math.min(a, LEVEL_CAP)) * (1 + EXPECTED_GEAR_DMG_INC[a - 1] / 100)
}

// Courts term (lead H5): 0 below AL10, 2 from AL10, 4 from AL15, 7 from AL20.
export function courtsAt(al: number): number {
  const a = clampAl(al)
  return a >= 20 ? 7 : a >= 15 ? 4 : a >= 10 ? 2 : 0
}

export function expectedMaxHp(al: number): number {
  const a = clampAl(al)
  const lvl = Math.min(a, LEVEL_CAP)
  return (HP_BASE + (lvl - 1) * HP_PER_LEVEL + courtsAt(a) * HP_PER_COURT) * (1 + EXPECTED_GEAR_LIFE_INC[a - 1] / 100)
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
