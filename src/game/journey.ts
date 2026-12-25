import { LIMIT, angle, clamp, digSite, islands, mouth, place, spawn, type Point } from './world'
import { binds, defaults, elders, items, tidePath, weapons, type Settings, type Stock } from './catalog'
import { BAR } from './satchel'
import { validDeep, type DeepSave } from './deep-sites'
import { validErrands, type ErrandSave } from './errand-list'
import { validDelve } from './delve/rules'
import { mendSea, validSea, type SeaSave } from './water/skills'
import { dungeon, dungeonFor } from './dungeon'
import type { DelveSave } from './delve/view'
import { campaign, options, type Beat } from './missions'
import { aggregateStats, applyHook, equipItem, type ItemInstance, type Slot } from './items'
import type { SkillId, SkillSeat } from './items/types'
import {
  attrsOk,
  codexOk,
  gearVaultOk,
  itemOk,
  manualsOk,
  migrate,
  sanitizeGear,
  migrateArmory2,
  armory2Ok,
  starterWeapon,
  STASH_MAX,
  syncWeapon,
  WEAPON_BASE_BY_INDEX,
  zeroAttrs,
  type Quarantined,
} from './items/migrate'
import { LEVEL_CAP, MISSION_TABLE, PITY, PITY_UNIQUE_HEAD_START, expeditionAl, missionAl, storyAl, overlevelMult, xpToNext } from './progression'

export const key = 'tideborn:sovereign:journey:4'
export const keyV3 = 'tideborn:sovereign:journey:3'
export const settingsKey = 'tideborn:sovereign:settings:3'
export const freeFlags = ['aroa_free', 'cayama_free', 'maruva_free', 'itabo_free', 'guani_free', 'itana_free']
export const courtFlags = [
  'court_aroa',
  'court_cayama',
  'court_maruva',
  'court_itabo',
  'court_guani',
  'court_itana',
  'court_ceniza',
]
export const has = (j: Journey, f: string) => !f || j.flags.includes(f)
export const flag = (j: Journey, f: string) => {
  if (f && !has(j, f)) j.flags.push(f)
}
export const add = (bag: Stock, id: string, n = 1) => {
  bag[id] = clamp((bag[id] || 0) + n, 0, 9999)
  if (bag[id] === 0) delete bag[id]
}
export const count = (j: Journey, prefix: string) => j.flags.filter((f) => f.startsWith(prefix)).length
export const unity = (j: Journey) =>
  clamp(
    freeFlags.filter((f) => has(j, f)).length * 5 +
      Number(has(j, 'council_full')) * 10 +
      courtFlags.filter((f) => has(j, f)).length * 2 +
      count(j, 'outpost_') +
      count(j, 'quest_') * 3 +
      count(j, 'zemi_returned_') * 0.5 +
      Number(has(j, 'met_oyani')) * 0.5 +
      Number(has(j, 'court_itana')) * 1.5,
    0,
    100,
  )
// Gear stats (SPEC2 §4): lifeInc is a percent of the base, spirit and stamina are flat additions.
// 0.24: `life` is flat, `lifeInc` a percent of base plus flat. Past 150% the percent counts half (spec 2.3), so stacking it stays worth less than each point of life.
export const softLife = (x: number) => (x <= 150 ? x : 150 + (x - 150) * 0.5)
export const maxHp = (j: Journey) => {
  const st = aggregateStats(j).stats
  return (120 + (j.level - 1) * 18 + 20 * courtFlags.filter((f) => has(j, f)).length + 5 * (j.inventory.knot || 0) + st.life) * (1 + softLife(st.lifeInc) / 100)
}
export const maxSpirit = (j: Journey) =>
  100 +
  (j.level - 1) * 12 +
  15 * (count(j, 'spirit_') + Number(has(j, 'echoes_heard'))) +
  count(j, 'echo_') * 5 +
  aggregateStats(j).stats.spirit
export const maxStamina = (j: Journey) => 100 + 25 * Number(j.tidePath.includes(5)) + aggregateStats(j).stats.stamina
export const xpTarget = (j: Journey) => xpToNext(j.level)
// Every XP source goes through here (SPEC2 §3.5, H17): callers pass raw kill or mission XP; xpGain and the overlevel factor apply once.
// xpGainPct: the xpGain sampled earlier (a kill pays on what was worn when the foe was first hit); absent reads the gear now
// al: the level of what paid it (a roaming foe has its own); absent = the journey's area level
export const xp = (j: Journey, n: number, xpGainPct?: number, al = areaLevel(j)) => {
  const { stats, hooks } = aggregateStats(j)
  const gain = applyHook('xp_gold_split', { activeHooks: hooks, stats }, 1 + (xpGainPct ?? stats.xpGain) / 100)
  j.xp += Math.round(n * gain * overlevelMult(j.level, al))
  while (j.xp >= xpTarget(j) && j.level < LEVEL_CAP) {
    j.xp -= xpTarget(j)
    j.level++
    restore(j)
  }
}
// Area level (SPEC2 C3, H7): story = the current mission's AL; after the campaign = the highest story AL (the table never
// decreases); an expedition = its Tide tier, site (cave or home isle) and depth.
export function areaLevel(j: Journey) {
  if (j.roam || (j.tide.tier && has(j, 'campaign_complete'))) return expeditionAl(j.tide.tier, j.cave >= 0 ? j.cave : j.home, j.tide.depth)
  return missionAl(campaign[Math.min(j.mission, campaign.length - 1)].id)
}
// The level of a story fight: the mission's, or higher for a hero who outgrew it
export const storyLevel = (j: Journey) =>
  j.roam || j.mission >= campaign.length ? areaLevel(j) : storyAl(campaign[j.mission].id, j.level)
// The least an island's land may be: the story's level less one, so an early island is never dead ground. A Tide tier sets its own
export const landFloor = (j: Journey) => (j.roam || j.tide.tier ? 0 : areaLevel(j) - 1)
// Only the granted starter (uid start-w*, or legacy-w from a v3 migration) at ilvl 1 is disposable: a dropped normal weapon is kept (#10)
const plainStarter = (it?: ItemInstance) =>
  !!it && /^(start-w\d*|legacy-w)$/.test(it.uid) && it.ilvl === 1 && it.rarity === 'normal' && !it.affixes.length
// T5 equips through here, not items' equipItem: the §9.2 reqLevel gate and stash swap, then the weapon school follows (H8)
export function equipGear(j: Journey, item: ItemInstance) {
  const r = equipItem(j, item)
  if (r.ok) {
    syncWeapon(j)
    j.hp = Math.min(j.hp, maxHp(j))
    j.spirit = Math.min(j.spirit, maxSpirit(j))
    j.stamina = Math.min(j.stamina, maxStamina(j))
  }
  return r
}
// The weapon a switch to school n puts in hand: the one held, else a stashed one of that school, else a plain starter.
export function schoolWeapon(j: Journey, n: number): ItemInstance {
  const base = WEAPON_BASE_BY_INDEX[n],
    cur = j.equipped.weapon
  return cur?.baseId === base ? cur : (j.stash.find((it) => it.baseId === base) ?? starterWeapon(n, `start-w${n}`))
}
// A school change (story beat or the Pack school list). The weapon slot follows (H8): a stashed weapon of that school, else a
// plain starter. A plain starter is not stashed; any other weapon goes to the stash, and a full stash refuses the change.
export function selectSchool(j: Journey, n: number) {
  if (!WEAPON_BASE_BY_INDEX[n]) return false
  const cur = j.equipped.weapon,
    next = schoolWeapon(j, n)
  if (next !== cur) {
    const i = j.stash.indexOf(next)
    if (i < 0 && cur && !plainStarter(cur) && j.stash.length >= STASH_MAX) return false
    if (i >= 0) j.stash.splice(i, 1)
    if (cur && !plainStarter(cur)) j.stash.push(cur)
    j.equipped = { ...j.equipped, weapon: next }
    j.gearVersion++
  }
  j.weapon = n
  return true
}
export const restore = (j: Journey) => {
  j.hp = maxHp(j)
  j.spirit = maxSpirit(j)
  j.stamina = maxStamina(j)
}
export function consume(j: Journey, id: string) {
  const heal = items[id]?.heal
  if (!heal || !j.inventory[id] || (heal > 0 ? j.hp >= maxHp(j) : j.spirit >= maxSpirit(j))) return false
  add(j.inventory, id, -1)
  if (heal > 0) j.hp = Math.min(maxHp(j), j.hp + heal)
  else j.spirit = maxSpirit(j)
  return true
}
export const getTitle = (j: Journey) => campaign[j.mission]?.name || 'Open Waters'
export const timeStamp = (j: Journey) =>
  `${String(Math.floor(j.hour) % 24).padStart(2, '0')}:${String(Math.floor(j.hour * 60) % 60).padStart(2, '0')}`
export const duration = (n: number) =>
  `${Math.floor(n / 3600000)}h ${String(Math.floor((n / 60000) % 60)).padStart(2, '0')}m`
export const LOOT_FILTERS = ['all', 'magic', 'rare'] as const // what is picked up: everything, magic and better, rare and better
export type LootFilter = (typeof LOOT_FILTERS)[number]
export const FOUND_MAX = 800 // wild places a save may remember
type Times = Record<string, { startedAt: number; finishedAt: number; deaths: number }>
export function fresh(settings: Settings = defaults) {
  return {
    roam: false,
    schemaVersion: 4,
    ...spawn,
    yaw: 0,
    cave: -1,
    aboard: -1,
    hull: 60,
    mission: 0,
    beat: 0,
    done: 0,
    level: 1,
    xp: 0,
    hp: 120,
    spirit: 100,
    stamina: 100,
    storm: 0,
    weapon: 1, // school selector; syncWeapon keeps it equal to the equipped weapon's school
    equipped: { weapon: starterWeapon(1, 'start-w') } as Partial<Record<Slot, ItemInstance>>,
    stash: [] as ItemInstance[],
    // 0.19 Armory: allocated attribute points, the village gear vault, aspects known (id -> best roll 0..1), learned temper manuals
    attrs: zeroAttrs(),
    gearVault: [] as ItemInstance[],
    codex: {} as Record<string, number>,
    manuals: [] as string[],
    pity: { elite: Math.round(PITY.unique[0] * PITY_UNIQUE_HEAD_START) },
    // 0.24 (spec 6, 8, 10): owned path nodes, skill seats, first-run steps done, the pending War Cache and the vendor's state
    currents: [] as number[],
    seats: {} as Partial<Record<SkillId, SkillSeat>>,
    firstRun: [] as string[],
    armoryRev: 2 as const,
    cache: [] as ItemInstance[],
    vendor: { restocks: 0, caches: 0, taken: [] as number[] },
    foundUniques: [] as string[],
    slain: {} as Record<string, number>, // 0.25: named uniques beaten in free roam, id -> how often
    tide: { unlocked: false, tier: 0 as 0 | 1 | 2 | 3, depth: 0 },
    gearVersion: 0,
    quarantinedItems: [] as Quarantined[],
    gold: 12,
    stones: 0,
    settings,
    flags: [] as string[],
    playtimeMs: 0,
    savedAt: 0,
    missionTimes: { 'P-1': { startedAt: 0, finishedAt: 0, deaths: 0 } } as Times,
    discovered: [0],
    seen: [] as number[],
    home: 0,
    inventory: { guava: 2, cord: 1, bread: 1, yuca: 2, salve: 2, fire_gourd: 3, thunder_conch: 1, glass_ward: 1 } as Stock,
    bar: [...BAR], // 0.26: what keys 1-4 hold (satchel.ts)
    lootFilter: 'all' as LootFilter,
    found: [] as string[], // 0.26: wild places discovered (wilds.ts ids); a found hamlet is a travel point
    // 0.26: side quests (errands) and what was found under the sea (deep). Absent until first used, so a save reads back equal
    // contracts: how many are done. left: the best gear still on the ground. delve: temple depths, tablets and the run in play
    ...({} as { errands?: ErrandSave; deep?: DeepSave; contracts?: number; left?: ItemInstance[]; delve?: DelveSave; sea?: SeaSave }), // sea: crafts, medals and fish (water/skills.ts)
    vault: { wood: 4, leaf: 2 } as Stock,
    hold: {} as Stock,
    ship: { name: 'Free Tide', type: 0, crew: 1, tiers: [0, 0, 0] },
    pin: null as (Point & { label: string }) | null,
    hour: 7 + 40 / 60,
    tidePath: [] as number[],
    tracks: [] as number[],
    fauna: [] as number[],
    checkpoint: 0,
    spent: [] as string[],
    shipyard: 0,
    // Your ship left at sea, and the hp fraction of each foe in a fight you walked away from (0 = dead), keyed by encounter
    moored: null as (Point & { yaw: number; type: number }) | null,
    fights: {} as Record<string, number[]>,
    // Scenery you broke, per island: packed ints (scars.ts). A save without it has no damage; scarGrid names the 2 m grid they are keyed on
    scars: {} as Record<string, number[]>,
    scarGrid: 1,
    worldRev: 1, // 0.26: the islands are twice the size (upgrade())
  }
}
export type Journey = ReturnType<typeof fresh>
// Atlas expeditions are deliberately volatile. Do not touch the campaign slot.
// `from` is the campaign journey: an expedition copies its level, gear and tide state (SPEC2 H7). Without it the old level-7 start remains.
export function expedition(settings: Settings, site: number, cave: boolean, from?: Journey) {
  const j = fresh(settings)
  const start = cave ? dungeon(site).spawn : place(site, 0, site < 8 ? 40 : Math.round(islands[site].rz * 0.32))
  Object.assign(j, start, {
    roam: true,
    cave: cave ? site : -1,
    mission: campaign.length,
    weapon: from ? from.weapon : 0,
    level: from ? from.level : 7,
    xp: from ? from.xp : 0,
    equipped: from ? (structuredClone(from.equipped) as Journey['equipped']) : { weapon: starterWeapon(0, 'start-w') },
    stash: from ? structuredClone(from.stash) : [],
    attrs: from ? { ...from.attrs } : j.attrs,
    codex: from ? { ...from.codex } : j.codex,
    manuals: from ? [...from.manuals] : j.manuals,
    pity: from ? { ...from.pity } : j.pity,
    foundUniques: from ? [...(from.foundUniques ?? [])] : j.foundUniques,
    lootFilter: from?.lootFilter ?? j.lootFilter,
    deep: structuredClone(from?.deep),
    sea: structuredClone(from?.sea),
    errands: structuredClone(from?.errands),
    // a new voyage keeps the depths reached and the tablets read, never a run in progress
    delve: from?.delve && { best: [...from.delve.best], lore: [...from.delve.lore], runs: from.delve.runs },
    slain: from ? { ...from.slain } : j.slain,
    currents: from ? [...(from.currents ?? [])] : j.currents,
    seats: from ? structuredClone(from.seats ?? {}) : j.seats,
    firstRun: from ? [...(from.firstRun ?? [])] : j.firstRun,
    cache: from ? structuredClone(from.cache ?? []) : j.cache,
    vendor: from?.vendor ? structuredClone(from.vendor) : j.vendor,
    tide: from ? { ...from.tide } : j.tide,
    home: site < 8 ? site : 0,
    discovered: [site],
    seen: islands.map((a) => a.id),
    gold: 370,
    stones: 14,
    storm: 100,
    ship: { name: 'Free Tide', type: 4, crew: 18, tiers: [1, 1, 1] },
    hour: site === 5 ? 16 : site === 6 ? 18.3 : 7.93,
    yaw: site < 8 || cave ? 0 : Math.PI,
  })
  j.flags = [
    'p_drowned',
    'p_tideborn',
    'court_aroa',
    'cayama_free',
    'met_arani',
    'aroa_free',
    'council_three',
    'ship_caravel',
    'spirit_ray',
    'itana_free',
    'deep_breath',
    'herald_pact',
    'echoes_heard',
    'quest_7_done',
    'quest_1_done',
    'vision_chests',
  ]
  j.inventory = { guava: 5, salve: 3, cord: 10, leaf: 4, wood: 9, pearl: 3, tonic: 4, bread: 2, yuca: 3 }
  if (from) {
    // The Tide ladder state rides along (H7): the tier selector reads campaign_complete and the trial flags
    j.flags.push(...from.flags.filter((f) => f === 'campaign_complete' || f.startsWith('tide_trial_')))
    for (const id of CARRIED) if (from.inventory[id]) j.inventory[id] = from.inventory[id]
  }
  syncWeapon(j)
  restore(j)
  return j
}
// What goes out with an expedition and comes home: materials, and the gems and glyphs that move between the pack, sockets and support
// seats. Left at camp, a gem taken out of its place on an expedition would be lost at settle.
const CARRIED = Object.keys(items).filter((id) => ['Material', 'Gem', 'Glyph'].includes(items[id].kind))
export function current(j: Journey): Beat | undefined {
  const t = beat(j)
  if (!t?.inside) return t
  // below, the story stands where this temple laid it out
  const m = campaign[j.mission],
    // the plan's own array, not anchor()'s copies: a goal stays the same object from frame to frame, as the mission data did
    points = dungeonFor({ cave: m.site, delve: j.delve }).plan.beats[`${m.id}:${j.beat}`]
  return points ? { ...t, points } : t
}
function beat(j: Journey): Beat | undefined {
  const m = campaign[j.mission],
    s = m?.steps[j.beat]
  if (!s) return
  if (m.id === '4-2' && j.beat === 0) {
    if (has(j, 'ibarra_ally'))
      return {
        ...s,
        label: 'Sail through the open water gate',
        lines: ['Ibarra|When the water gate opens, it won’t be by accident. I told you.'],
      }
    if (has(j, 'sairo_ally'))
      return {
        ...s,
        label: 'Meet Sairo at the bridge',
        points: [place(7, 37, 35)],
        lines: [
          'Sairo|Go! I’ll hold the bridge. Last one to the reef gate cleans the fish.',
          'Amana|Then I’ll clean. Go on.',
          'The signal tower|The bridge holds long enough. Sairo never reaches the other side.',
        ],
      }
    return {
      ...s,
      kind: 'dive',
      label: 'Dive into the cistern passage',
      points: [place(7, -42, -25)],
      lines: ['Amana|No one on the wall heard us. Up through the cistern.'],
    }
  }
  if (m.id === '2-8' && s.speaker === 'Sairo' && has(j, 'sairo_stung'))
    return { ...s, lines: ['Sairo|You said it at the council fire. Now watch me do it.', ...s.lines] }
  if (m.id === '4-5' && s.kind === 'cast')
    return {
      ...s,
      lines:
        unity(j) >= 70
          ? [
              'Araya|Hear them? Let go of me.',
              'The last wave|The elders sing from the canoes. A hundred more voices join them. The tide carries you both ashore.',
            ]
          : [
              'Araya|Give me your tide, child. Only one of us walks home.',
              'The last wave|You let go. The wave takes the fleet and with it, your mother.',
            ],
    }
  if (m.id === '4-6') return { ...s, lines: ending(j) }
  return s
}
export const waypoint = (j: Journey): Point | undefined => {
  const t = current(j)
  if (j.cave >= 0 && !(t?.inside && j.cave === campaign[j.mission].site)) {
    const d = dungeonFor(j)
    return has(j, `ruin_${j.cave}`) ? d.exit : d.objective
  }
  if (!t) return
  if (j.cave < 0 && t.inside) return digSite(campaign[j.mission].site)
  return t.points[Math.min(j.done, t.points.length - 1)]
}
export function target(j: Journey) {
  return j.cave < 0 && j.pin ? j.pin : waypoint(j)
}
export const charts: {
  id: string
  title: string
  detail: string
  xp: number
  gold: number
  done: (j: Journey) => boolean
}[] = [
  {
    id: 'beyond_blue',
    title: 'Beyond the Blue',
    detail: 'Set foot on all eight inhabited isles.',
    xp: 100,
    gold: 40,
    done: (j) => [0, 1, 2, 3, 4, 5, 6, 7].every((n) => j.discovered.includes(n)),
  },
  {
    id: 'keepers_sun',
    title: 'The Keepers’ Sun',
    detail: 'Win every court of the archipelago.',
    xp: 150,
    gold: 0,
    done: (j) => courtFlags.every((f) => has(j, f)),
  },
  {
    id: 'lost_flotilla',
    title: 'The Lost Flotilla',
    detail: 'Recover eighteen drifted cargo crates.',
    xp: 150,
    gold: 60,
    done: (j) => count(j, 'cargo_') >= 18,
  },
  {
    id: 'voices_water',
    title: 'Voices of the Water',
    detail: 'Hear the Mist Heron, the Laughing Ray and the Reef Guardian.',
    xp: 100,
    gold: 0,
    done: (j) => ['spirit_heron', 'spirit_ray', 'spirit_reef'].every((f) => has(j, f)),
  },
]
/** Guanín in, up to the most a save may hold: one coin more and the save is refused */
export const earn = (j: { gold: number }, n: number) => { j.gold = Math.min(1000000, j.gold + n) }
export function claimCharts(j: Journey) {
  const out: string[] = []
  for (const c of charts)
    if (!has(j, `chart_${c.id}`) && c.done(j)) {
      flag(j, `chart_${c.id}`)
      earn(j, c.gold)
      xp(j, c.xp)
      out.push(`Chart complete · ${c.title} · +${c.xp} XP`)
    }
  return out
}
export function ending(j: Journey) {
  const araya = unity(j) >= 70,
    ibarra = has(j, 'ibarra_ally'),
    sairo = has(j, 'sairo_ally'),
    gone = has(j, 'ibarra_gone'),
    charted = charts.filter((c) => has(j, `chart_${c.id}`) || c.done(j)).length
  return [
    araya
      ? 'One Tide|The canoe song brings Araya back. At the next First Catch, she is waiting for you at the fire.'
      : 'The Tide Remembers|Araya becomes the sea. In the quiet at the turn of each tide, you still hear her breathe.',
    has(j, 'memory_tide')
      ? 'The tide|You gave her memory back to the sea. It is why the harbors still sing her name.'
      : has(j, 'memory_stone')
        ? 'The stone|You kept her memory in the stone. It is why the old walls still stand.'
        : '',
    ibarra
      ? 'Ibarra|“These isles are sovereign.” I took your words home. No fleet came for a generation.'
      : gone
        ? ''
        : 'The horizon|Years later, red sails were seen again. The isles were ready.',
    gone
      ? 'The horizon|Ibarra sailed with no pact. Some say he still watches the reef from far out. Years later, red sails were seen again, and the isles were ready.'
      : '',
    !sairo
      ? 'Liani|Where is my brother? Far beyond the reef a lone canoe turns toward home.'
      : ibarra
        ? 'The pier|Sairo and Liani meet on Aroa’s pier. He races you again, and loses.'
        : 'The Sentinel|Liani lights a fire for her brother. Every home on Aroa answers.',
    has(j, 'voice_fishers')
      ? 'Toaro|The fishers sit at my council now, and the nets are mended before we ask.'
      : has(j, 'voice_elders')
        ? 'Toaro|My elders still hold the council fire. We listen longer, since that night.'
        : '',
    has(j, 'tona_harbors')
      ? 'Tona|The harbor songs were carved first. Every tide, the harbors are full.'
      : has(j, 'tona_araya')
        ? 'Tona|Araya’s song is sung at every hearth, and the children know it.'
        : '',
    has(j, 'oyani_stars')
      ? 'Oyaní|My star-readers teach the young to steer by night. No canoe is lost to the dark.'
      : has(j, 'oyani_roots')
        ? 'Oyaní|My root-keepers tend the old groves. Nothing planted is forgotten.'
        : '',
    charted ? `The charts|${charted} of ${charts.length} island charts are complete.` : '',
    'Tideborn: Sovereign Isles|Open Waters · The archipelago is yours to explore. Araya’s Mantle is now yours.',
  ].filter(Boolean)
}
export function advance(j: Journey, choice = '') {
  const m = campaign[j.mission],
    t = current(j)
  if (!t || !m) return ''
  if (t.choice && !options(t.choice).some((o) => o.flag === choice)) return ''
  if (t.choice) flag(j, choice)
  if (m.id === '4-2' && (has(j, 'ibarra_dead') || has(j, 'ibarra_gone')) && has(j, 'sairo_ally')) flag(j, 'sairo_dead')
  j.pin = null
  j.done = 0
  j.beat++
  if (j.beat < m.steps.length) return ''
  const time = j.missionTimes[m.id] ?? { startedAt: j.playtimeMs, finishedAt: 0, deaths: 0 }
  time.finishedAt = j.playtimeMs
  j.missionTimes[m.id] = time
  m.flags.forEach((f) => flag(j, f))
  j.stones += m.stones
  // Lead C2: the mission pays its budget XP (live XP × MISSION_XP_MULT), raw; xp() applies xpGain and the overlevel factor
  const gain = MISSION_TABLE.find((r) => r.id === m.id)?.budgetXp ?? m.xp
  xp(j, gain, undefined, j.level) // paid in full however far the open world has taken you
  j.beat = 0
  j.mission++
  j.vendor = { restocks: 0, caches: 0, taken: [] } // a finished mission restocks the trader at the base price
  if (campaign[j.mission])
    j.missionTimes[campaign[j.mission].id] = { startedAt: j.playtimeMs, finishedAt: 0, deaths: 0 }
  switch (m.id) {
    case 'P-1':
      earn(j, 10)
      add(j.inventory, 'guava', 2)
      break
    case 'P-2':
      selectSchool(j, 0)
      break
    case '1-3':
      earn(j, 25)
      break
    case '1-4':
      add(j.inventory, 'wood', 4)
      break
    case '1-5':
      j.ship.type = 1
      break
    case '1-6':
      add(j.inventory, 'charm')
      break
    case '2-3':
      flag(j, 'deep_breath')
      break
    case '2-5':
      j.ship.crew = 18
      break
    case '2-6':
      j.ship.type = 4
      break
    case '2-7':
      j.hour = 19.2
      break
    case '2-8':
      j.hour = 5.9
      break
    case '3-1':
      j.hour = 19.9
      break
    case '3-7':
      j.storm = 100
      break
    case '4-6':
      j.hour = 7.5
      if (unity(j) >= 70) flag(j, 'araya_lives')
      // The Tide ladder opens (SPEC2 §3.4, H7): Rising unlocks on campaign_complete
      flag(j, 'campaign_complete')
      j.tide.unlocked = true
      break
  }
  restore(j)
  const hint = weapons.find((w) => w.requires && m.flags.includes(w.requires))?.name
  return `${m.name} complete${hint ? ` · ${hint} unlocked` : gain ? ' · +' + gain + ' XP' : ''}`
}
const legalFlags = new Set([
  ...campaign.flatMap((m) => m.flags),
  ...courtFlags,
  'araya_lives',
  'deep_breath',
  'sairo_ally',
  'sairo_exiled',
  'sairo_dead',
  'ibarra_ally',
  'ibarra_dead',
  'ibarra_gone',
  ...['voice_fishers', 'voice_elders', 'tona_harbors', 'tona_araya', 'oyani_stars', 'oyani_roots', 'memory_tide', 'memory_stone'],
  ...Array.from({ length: 8 }, (_, n) => ['a', 'b'].map((k) => `keeper_${n}_${k}`)).flat(),
  ...['beyond_blue', 'keepers_sun', 'lost_flotilla', 'voices_water'].map((c) => `chart_${c}`),
  'sairo_stung',
  'sairo_stayed',
  'surveyed',
  'legacy',
  'ghost_sails',
  ...['campaign_complete', 'tide_trial_rising', 'tide_trial_storm', 'tide_trial_abyss'], // SPEC2 §8.5
])
// 0.26: the map moved to Tab. Settings saved before it (no `keys`) follow once, unless you had moved those keys yourself
export function upgradeSettings(t: unknown) {
  const s = t as Settings | null, b = s?.binds as Record<string, string> | undefined
  if (!s || typeof s !== 'object' || !b || typeof b !== 'object') return t
  for (const k of ['slot1', 'slot2', 'slot3', 'slot4', 'swap'] as const) b[k] ??= binds[k]
  s.numbers ??= true
  s.resolution ??= defaults.resolution
  s.look ??= defaults.look
  b.kick ??= ['o', ';', ',', '.'].find((k) => !Object.values(b).includes(k)) ?? 'o' // never u j k n b: those aim
  b.target ??= ['\\', ';', ',', '.', '/', '[', ']'].find((k) => !Object.values(b).includes(k)) ?? '\\'
  if (s.keys !== undefined) return t
  const free = (k: string) => !Object.values(b).includes(k)
  if (b.journal === 'tab') b.journal = ['y', 'o', 'm'].find(free) ?? 'y'
  if (b.atlas === 'm' && free('tab')) b.atlas = 'tab'
  s.keys = 1
  return t
}
export function validSettings(t: unknown): t is Settings {
  if (typeof t !== 'object' || !t) return false
  const s = t as Settings
  return (
    ['Balanced', 'Cinematic', 'Performance'].includes(s.quality) &&
    ['Story', 'Normal', 'Hard'].includes(s.difficulty) &&
    ['motion', 'sound', 'labels', 'largeText', 'toggle'].every(
      (k) => typeof s[k as keyof Settings] === 'boolean',
    ) &&
    (s.calmSea === undefined || typeof s.calmSea === 'boolean') &&
    (s.screen === undefined || s.screen === 'turned' || s.screen === 'upright') &&
    (s.numbers === undefined || typeof s.numbers === 'boolean') &&
    (s.look === undefined || typeof s.look === 'string') &&
    (s.resolution === undefined || typeof s.resolution === 'string') &&
    (s.tips === undefined || (Array.isArray(s.tips) && s.tips.length < 20 && s.tips.every((t) => typeof t === 'string' && t.length < 20))) &&
    [s.volume, s.sensitivity].every((n) => Number.isFinite(n) && n >= 0 && n <= 100) &&
    !!s.binds &&
    Object.keys(binds).every(
      (k) =>
        typeof s.binds[k as keyof typeof binds] === 'string' && s.binds[k as keyof typeof binds].length < 15,
    )
  )
}
// A parsed v3 slot becomes v4 in place (SPEC2 §8.4, M7: migrate() runs only on 3). In place so a caller that validates a
// v3 backup or export (Panels restore, the voyage route) then holds a real v4 journey.
// 0.24: a 0.23 save has no foundUniques; the uniques it holds right now are the ones it has found
function ownedUniqueIds(o: Record<string, unknown>): string[] {
  const all = [...Object.values((o.equipped ?? {}) as Record<string, unknown>), ...(Array.isArray(o.stash) ? o.stash : []), ...(Array.isArray(o.gearVault) ? o.gearVault : [])]
  const ids = all.map((it) => (it as { uniqueId?: unknown } | null)?.uniqueId).filter((u): u is string => typeof u === 'string')
  return [...new Set(ids)]
}
function upgrade<T extends object>(v: T): T {
  const o = v as Record<string, unknown>
  // 0.19: a 0.18 save has no attrs, gearVault, codex or manuals; they default in place. A present but bad value stays for validJourney to refuse.
  if (o.attrs === undefined) o.attrs = zeroAttrs()
  if (o.gearVault === undefined) o.gearVault = []
  if (o.codex === undefined) o.codex = {}
  if (o.manuals === undefined) o.manuals = []
  if (o.foundUniques === undefined) o.foundUniques = ownedUniqueIds(o)
  if (o.slain === undefined) o.slain = {} // 0.25
  if (o.found === undefined) o.found = [] // 0.26
  if (o.bar === undefined) { // 0.26: an older save gets a first handful of charms with the bar
    o.bar = [...BAR]
    const bag = o.inventory as Stock
    if (bag && typeof bag === 'object') for (const [id, n] of [['fire_gourd', 3], ['thunder_conch', 1], ['glass_ward', 1]] as const) bag[id] ??= n
  }
  upgradeSettings(o.settings)
  if (o.worldRev === undefined) {
    // 0.26: every island grew, so an old spot may now be sea or rock. You wake in your home village; a chamber keeps its own floor plan
    o.worldRev = 1
    // The tide tier now sets the level of the whole world after the story: an old one starts Calm and picks its tier in the Atlas
    const tide = o.tide as { tier?: unknown } | null
    if (tide && typeof tide === 'object' && [1, 2, 3].includes(tide.tier as number)) tide.tier = 0
    if (!((o.cave as number) >= 0) && islands[o.home as number]) Object.assign(o, place(o.home as number, 0, 40), { aboard: -1, yaw: 0 })
    Object.assign(o, { moored: null, pin: null, scars: {} })
    if (o.mission === 1) Object.assign(o, { beat: 0, done: 0 }) // the race and the drowning after it start again from the pier
  }
  if (o.schemaVersion === 3) {
    const done = Number(o.mission) >= campaign.length
    Object.assign(o, migrate(o, done))
    if (done && Array.isArray(o.flags) && !o.flags.includes('campaign_complete')) o.flags.push('campaign_complete')
  }
  if (o.armoryRev === undefined) Object.assign(o, migrateArmory2(o)) // after v3, which may raise the level it reads
  return v
}
// Accepts schema 3 (upgraded to 4 first) and 4 (SPEC2 §8.6, M7). Stock ids stay strict (storage.cjs:43).
export function validJourney(value: unknown): value is Journey {
  if (!value || typeof value !== 'object') return false
  const j = upgrade(value) as Journey,
    integer = (n: number, m = 100000) => Number.isInteger(n) && n >= 0 && n <= m
  // Gear first: maxHp and friends below read aggregateStats(j.equipped)
  const gear = j.equipped as unknown,
    tide = j.tide as unknown as Record<string, unknown> | null,
    pity = j.pity as unknown as Record<string, unknown> | null
  if (
    !gear ||
    typeof gear !== 'object' ||
    Array.isArray(gear) ||
    !Object.entries(gear).every(([slot, it]) => itemOk(it, slot)) ||
    !Array.isArray(j.stash) ||
    j.stash.length > STASH_MAX ||
    !j.stash.every((it) => itemOk(it)) ||
    !attrsOk(j.attrs, j.level) ||
    !gearVaultOk(j.gearVault) ||
    !codexOk(j.codex) ||
    !manualsOk(j.manuals) ||
    !armory2Ok(j as unknown as Record<string, unknown>) ||
    !pity ||
    typeof pity !== 'object' ||
    !integer(pity.elite as number) ||
    !['legendary', 'set', 'ancestral', 'mythic'].every((k) => pity[k] === undefined || integer(pity[k] as number)) ||
    !Array.isArray(j.foundUniques) ||
    j.foundUniques.length > 400 ||
    !j.foundUniques.every((u) => typeof u === 'string' && u.length < 64) ||
    !Array.isArray(j.bar) || j.bar.length !== 4 || !j.bar.every((id) => id === '' || Object.hasOwn(items, id)) ||
    (j.lootFilter !== undefined && !LOOT_FILTERS.includes(j.lootFilter)) ||
    !validDeep(j.deep) ||
    !(j.contracts === undefined || (Number.isInteger(j.contracts) && j.contracts >= 0)) ||
    !(j.left === undefined || (Array.isArray(j.left) && j.left.length <= 40 && j.left.every((it) => itemOk(it)))) ||
    !validErrands(j.errands) ||
    !validDelve(j.delve) ||
    !validSea(j.sea) ||
    !Array.isArray(j.found) || j.found.length > FOUND_MAX || !j.found.every((id) => typeof id === 'string' && id.length < 40) ||
    !j.slain ||
    typeof j.slain !== 'object' ||
    Array.isArray(j.slain) ||
    Object.keys(j.slain).length > 100 ||
    !Object.entries(j.slain).every(([id, n]) => id.length < 64 && integer(n, 9999)) ||
    !tide ||
    typeof tide !== 'object' ||
    typeof tide.unlocked !== 'boolean' ||
    !integer(tide.tier as number, 3) ||
    !integer(tide.depth as number, 9) ||
    !Number.isSafeInteger(j.gearVersion) ||
    j.gearVersion < 0 ||
    !Array.isArray(j.quarantinedItems)
  )
    return false
  if (
    j.roam ||
    j.schemaVersion !== 4 ||
    !validSettings(j.settings) ||
    !integer(j.mission, campaign.length) ||
    !integer(j.beat, (campaign[j.mission]?.steps.length ?? 1) - 1) ||
    !integer(j.done, 30)
  )
    return false
  if (
    ![j.x, j.z, j.yaw].every(Number.isFinite) ||
    Math.abs(j.yaw) > 100000 ||
    Math.abs(j.x) > LIMIT + 5 ||
    Math.abs(j.z) > LIMIT + 5 ||
    ![j.cave, j.aboard].every(Number.isInteger) || // null + 1 is 1
    !integer(j.cave + 1, 8) ||
    !integer(j.aboard + 1, 6) ||
    !integer(j.home, 7)
  )
    return false
  if (
    ![
      j.hp,
      j.spirit,
      j.stamina,
      j.storm,
      j.hour,
      j.playtimeMs,
      j.savedAt,
      j.hull,
      j.level,
      j.gold,
      j.xp,
      j.stones,
    ].every((n) => Number.isFinite(n) && n >= 0) ||
    !integer(j.level, LEVEL_CAP) ||
    !j.level ||
    j.hour >= 24 ||
    j.storm > 100 ||
    !integer(j.weapon, 6) ||
    !integer(j.stones, 999) ||
    j.gold > 1000000
  )
    return false
  if (
    !j.ship ||
    !integer(j.ship.crew, 30) ||
    typeof j.ship.name !== 'string' ||
    j.ship.name.length > 30 ||
    !integer(j.ship.type, 5) ||
    !Array.isArray(j.ship.tiers) ||
    j.ship.tiers.length !== 3 ||
    !j.ship.tiers.every((n) => integer(n, 3))
  )
    return false
  if (
    !j.missionTimes ||
    typeof j.missionTimes !== 'object' ||
    !Array.isArray(j.spent) ||
    j.spent.some((s) => typeof s !== 'string')
  )
    return false
  if (
    !Array.isArray(j.flags) ||
    new Set(j.flags).size !== j.flags.length ||
    j.flags.some(
      (f) =>
        typeof f !== 'string' ||
        (!legalFlags.has(f) &&
          !/^(outpost|quest|echo|song|bounty|ruin|cache|talk|zemi_returned|cargo|found|inscription|legend|race|claimed)_\d+(_(done|free|begun|lifted))?$/.test(
            f,
          )),
    )
  )
    return false
  if (
    ['ibarra_ally', 'ibarra_dead', 'ibarra_gone'].filter((f) => has(j, f)).length > 1 ||
    (has(j, 'sairo_ally') && has(j, 'sairo_exiled')) ||
    (has(j, 'sairo_dead') && !(has(j, 'sairo_ally') && (has(j, 'ibarra_dead') || has(j, 'ibarra_gone'))))
  )
    return false
  if (
    ![j.inventory, j.hold, j.vault].every(
      (b) =>
        b &&
        typeof b === 'object' &&
        !Array.isArray(b) &&
        Object.entries(b).every(([id, n]) => Object.hasOwn(items, id) && integer(n, 9999)),
    )
  )
    return false
  if (
    ![j.discovered, j.seen, j.tidePath, j.tracks, j.fauna].every(
      (a) => Array.isArray(a) && a.every((n) => integer(n, 37)),
    )
  )
    return false
  if (
    j.pin &&
    (!Number.isFinite(j.pin.x) ||
      !Number.isFinite(j.pin.z) ||
      Math.max(Math.abs(j.pin.x), Math.abs(j.pin.z)) > LIMIT + 30 ||
      typeof j.pin.label !== 'string' ||
      j.pin.label.length > 120)
  )
    return false
  const m = j.moored as unknown, f = j.fights as unknown
  if (m != null) {
    const o = m as Record<string, number>
    if (typeof m !== 'object' || ![o.x, o.z, o.yaw].every(Number.isFinite) || Math.max(Math.abs(o.x), Math.abs(o.z)) > LIMIT + 30 || !integer(o.type, 5)) return false // any hull you can stand on, the galleon included
  }
  if (f != null) {
    if (typeof f !== 'object' || Array.isArray(f) || Object.keys(f).length > 1000) return false // above every fight there is to leave half won (wild sites alone: 466)
    if (Object.entries(f).some(([k, v]) => k.length > 60 || !Array.isArray(v) || v.length > 8 || v.some((n) => !Number.isFinite(n) || n < 0 || n > 1))) return false
  }
  const sc = j.scars as unknown
  if (sc != null) {
    if (typeof sc !== 'object' || Array.isArray(sc)) return false
    let n = 0
    for (const [k, v] of Object.entries(sc)) {
      if (!/^\d{1,2}m?$/.test(k) || !Array.isArray(v) || v.length > 600 || v.some((x) => !Number.isInteger(x) || x < 0 || x > 2 ** 40)) return false
      n += v.length
    }
    if (n > 3000) return false
  }
  if (j.scarGrid != null && !integer(j.scarGrid, 99)) return false
  if (
    !Number.isFinite(j.checkpoint) ||
    j.checkpoint < 0 ||
    j.checkpoint > j.playtimeMs / 1000 + 0.1 ||
    j.done > (campaign[j.mission]?.steps[j.beat].count ?? 0)
  )
    return false
  if (
    Object.entries(j.missionTimes).some(
      ([key, v]) =>
        !campaign.some((m) => m.id === key) ||
        !v ||
        !integer(v.deaths) ||
        ![v.startedAt, v.finishedAt].every((n) => Number.isFinite(n) && n >= 0),
    )
  )
    return false
  return (
    j.hp <= maxHp(j) + 0.01 &&
    j.spirit <= maxSpirit(j) + 0.01 &&
    j.stamina <= maxStamina(j) + 0.01 &&
    j.tidePath.every((n) => n < tidePath.length) &&
    j.tracks.every((n) => n < elders.length) &&
    j.fauna.every((n) => n < 7)
  )
}
export function save(j: Journey) {
  if (j.roam) return false
  try {
    j.savedAt = Date.now()
    localStorage.setItem(key, JSON.stringify(j))
    retireV3()
    return true
  } catch {
    return false
  }
}
// SPEC2 §8.1: the v3 slot stays until a v4 write succeeds, then it moves to :backup (removed only after the copy is written)
function retireV3() {
  try {
    const old = localStorage.getItem(keyV3)
    if (old === null) return
    localStorage.setItem(keyV3 + ':backup', old)
    localStorage.removeItem(keyV3)
  } catch {}
}
export const SAVE_WARNING = 'Progress is not being saved. Export your journey'
// Autosave with a once-per-session warning when storage refuses the write (roam journeys never save, so they stay silent)
export function saveOrWarn(j: Journey, warned: { done: boolean }, say: (message: string) => void) {
  const ok = save(j)
  if (!ok && !j.roam && !warned.done) {
    warned.done = true
    say(SAVE_WARNING)
  }
  return ok
}
// A balance patch must not lock a player out: vitals above the new maximum are clamped before validation
function clampVitals(slot: unknown) {
  if (!slot || typeof slot !== 'object') return
  const v = slot as Record<string, unknown>
  try {
    for (const [k, max] of [['hp', maxHp], ['spirit', maxSpirit], ['stamina', maxStamina]] as const) {
      const m = max(v as unknown as Journey)
      if (typeof v[k] === 'number' && Number.isFinite(v[k]) && v[k] > m) v[k] = m
    }
  } catch {}
}
// Keep only the two newest unreadable copies so repeated failed loads cannot fill the storage quota
function pruneCorrupt() {
  try {
    const prefix = key + ':corrupt:',
      old: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(prefix)) old.push(k)
    }
    old.sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)))
    for (const k of old.slice(2)) localStorage.removeItem(k)
  } catch {}
}
export function legacy(settings: Settings) {
  const j = fresh(settings)
  for (const oldKey of ['tideborn:united:journey:2', 'tideborn:journey:1', 'araya.v1']) {
    try {
      const raw = localStorage.getItem(oldKey)
      if (!raw) continue
      const old = JSON.parse(raw),
        idx = oldKey === 'araya.v1' ? [0, 2, 5] : [0, 1, 3, 0, 2, 5]
      if (!Array.isArray(old.defeated)) continue
      const totals = oldKey.includes('united')
        ? [6, 7, 9, 7, 8, 9]
        : oldKey === 'araya.v1'
          ? [5, 6, 7]
          : [6, 7, 9]
      idx.forEach((id, k) => {
        const score = Array.isArray(old.defeated[k]) ? new Set(old.defeated[k]).size : old.defeated[k]
        const won = old.won || old.finished || old.freed?.[k] || score >= (old.total?.[k] || totals[k])
        if (won) flag(j, freeFlags[id])
        if (old.shrines?.[k] || old.restored?.[k]) flag(j, courtFlags[id])
        if ((won || old.visited?.includes(k) || old.landed?.[k]) && !j.discovered.includes(id))
          j.discovered.push(id)
      })
      j.playtimeMs += Math.max(0, Number(old.elapsed ?? old.playtime) || 0) * 1000
      flag(j, 'legacy')
      if (oldKey.includes('united')) break
    } catch {
      continue
    }
  }
  if (!has(j, 'legacy')) return null
  restore(j)
  return validJourney(j) ? j : null
}
// An unreadable slot is copied, never deleted (SPEC2 §8.4 step 5); pruneCorrupt never matches these keys.
// The same text is stored once, so repeated failed loads cannot fill the quota.
function quarantine(slotKey: string, raw: string) {
  const prefix = slotKey + ':quarantine:'
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k?.startsWith(prefix) && localStorage.getItem(k) === raw) return
  }
  localStorage.setItem(prefix + Date.now(), raw)
}
// Load-side normalisation shared with the voyage route (server parity): v3 -> v4, sanitizeGear (quarantines, never drops),
// vitals clamped. validJourney runs after it and stays strict.
export function normalizeSlot(parsed: object): Record<string, unknown> {
  const slot = sanitizeGear(upgrade(parsed as Record<string, unknown>))
  clampVitals(slot)
  if (slot.sea !== undefined) slot.sea = mendSea(slot.sea) ?? undefined
  return slot
}
// Greedy field-by-field rebuild of a parseable slot that still fails validation: start from a fresh journey and keep every
// saved field that leaves it valid. Dependencies go first (vital maxima read level, flags, stock and gear; beat reads mission).
// A throw inside validation counts as invalid, never as "storage unavailable" (which would set the whole save aside)
const validSafe = (v: unknown) => {
  try {
    return validJourney(v)
  } catch {
    return false
  }
}
function repair(slot: Record<string, unknown>, settings: Settings): Journey {
  const j = fresh(validSettings(slot.settings) ? slot.settings : settings) as unknown as Record<string, unknown>
  const first = ['level', 'flags', 'inventory', 'tidePath', 'equipped', 'stash', 'mission', 'beat', 'done', 'playtimeMs', 'checkpoint']
  const last = ['hp', 'spirit', 'stamina']
  const keys = [...first, ...Object.keys(slot).filter((k) => !first.includes(k) && !last.includes(k)), ...last]
  for (let pass = 0; pass < 2; pass++)
    for (const k of keys) {
      if (!Object.hasOwn(slot, k) || j[k] === slot[k]) continue
      const was = j[k],
        v = slot[k]
      j[k] = v
      if (validSafe(j)) continue
      j[k] = was
      // An array is then kept element by element, so one bad flag does not cost every flag
      if (!Array.isArray(v)) continue
      const kept: unknown[] = []
      for (const e of v) {
        j[k] = [...kept, e]
        if (validSafe(j)) kept.push(e)
      }
      j[k] = kept.length ? kept : was
    }
  return j as unknown as Journey
}
// Parse, upgrade v3, sanitize gear and stock, clamp vitals, validate. A slot that parses to an object always loads (C1): if it
// still fails, the raw text is kept under :corrupt: and the journey is repaired. Unparseable text is quarantined; null = try the next slot.
function loadRaw(raw: string, settings: Settings, slotKey: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {}
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    quarantine(slotKey, raw)
    return null
  }
  let slot: Record<string, unknown>
  try {
    slot = normalizeSlot(parsed)
  } catch {
    slot = parsed as Record<string, unknown> // migration threw: repair keeps every field that validates, the raw copy is kept below
  }
  if (validSafe(slot)) return { journey: slot as unknown as Journey, error: '' }
  localStorage.setItem(key + ':corrupt:' + Date.now(), raw)
  pruneCorrupt()
  return {
    journey: repair(slot, settings),
    error: 'The previous save failed its integrity check. It was repaired, and a copy was preserved on this device.',
  }
}
// v4 first, then the v3 slot (or its :backup once a v4 save retired it), then the pre-0.10 imports (SPEC2 §8.4)
export function readSlot(settings: Settings): { journey: Journey | null; error: string } {
  try {
    let error = ''
    for (const k of [key, keyV3, keyV3 + ':backup']) {
      const raw = localStorage.getItem(k)
      if (!raw) continue
      const got = loadRaw(raw, settings, k)
      if (got) return { journey: got.journey, error: got.error || error }
      error = 'The previous save could not be read. A copy was preserved on this device.'
    }
    return { journey: legacy(settings), error }
  } catch {
    return { journey: null, error: 'Local storage is unavailable. Export your journey before leaving.' }
  }
}
export function routeTo(j: Journey, p: Point, label: string) {
  j.pin = { ...p, label }
  j.yaw = angle(j, p)
}
export function objective(j: Journey) {
  const t = current(j)
  if (j.pin && j.cave < 0) return j.pin.label
  if (j.cave >= 0 && !(t?.inside && j.cave === campaign[j.mission].site))
    return has(j, `ruin_${j.cave}`)
      ? 'Return to the temple entrance'
      : j.cave === 5 ? 'Descend to the sun disc' : 'Descend to the rite hall'
  if (t?.inside && j.cave < 0) return 'Return to the underground temple'
  return t?.label ?? 'Explore the Sovereign Isles'
}
export function returnPoint(j: Journey) {
  const task = current(j)
  if (task?.inside) return mouth(campaign[j.mission].site)
  if (j.cave >= 0) return digSite(j.cave)
  return place(j.home, 0, 31)
}
export const siteName = (j: Journey) =>
  j.cave >= 0
    ? [
        'Chamber of Dawn',
        'Hall of Rain',
        'Root Sanctuary',
        'Sunken Choir',
        'Salt Archive',
        'Star Temple',
        'Heart of Ash',
        'Captive Zemí Vault',
      ][j.cave]
    : islands[j.home].name
