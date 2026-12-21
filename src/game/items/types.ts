// Item model types and stat keys (SPEC2 §6.1, §15.2, §15.4). Pure: no runtime imports.

// Every item stat. Each key has a named consumer in SPEC2 §4 (checked by tools/progression-check.cjs).
// lifeRegen: kept by lead resolution M1; it has no affix family or base yet (open item, see report).
export const STAT_KEYS = {
  dmgInc: 'dmgInc',
  critChance: 'critChance',
  critDamage: 'critDamage',
  attackSpeed: 'attackSpeed',
  parryWindow: 'parryWindow',
  riposteDmg: 'riposteDmg',
  blockMit: 'blockMit',
  dmgRed: 'dmgRed',
  lifeInc: 'lifeInc',
  spirit: 'spirit',
  stamina: 'stamina',
  moveSpeed: 'moveSpeed',
  staminaRegen: 'staminaRegen',
  staminaCostRed: 'staminaCostRed',
  spiritCostRed: 'spiritCostRed',
  lifeOnHit: 'lifeOnHit',
  lifeRegen: 'lifeRegen',
  goldFind: 'goldFind',
  magicFind: 'magicFind',
  xpGain: 'xpGain',
  stormGain: 'stormGain',
  // 0.19 Armory. Attributes are flat points (allocated, gear, gems); stats.ts converts them (ATTR_RULES) before caps.
  might: 'might',
  grace: 'grace',
  lore: 'lore',
  resolve: 'resolve',
  armor: 'armor',                 // flat; armorReduction(armor, areaLevel) in stats.ts
  armorInc: 'armorInc',           // % more armor
  skillDmg: 'skillDmg',           // % damage of tide skills and the storm (sunburst, call, storm, pulses)
  poiseDmg: 'poiseDmg',           // % more poise build-up on foes
  lifeOnKill: 'lifeOnKill',       // flat life per kill
  spiritOnKill: 'spiritOnKill',   // flat spirit per kill
  staminaOnKill: 'staminaOnKill', // flat stamina per kill
  healInc: 'healInc',             // % more healing received (food, life on hit or kill, heal effects, regen)
  thorns: 'thorns',               // flat damage returned to a melee attacker that hits you
  shieldDur: 'shieldDur',         // % longer tide shield (combat.shield timer)
  offeringGain: 'offeringGain',   // % more Offering from rite glyphs
  cooldownRed: 'cooldownRed',     // % shorter tide skill cooldowns (combat.cool)
  // 0.24 (spec 2.1). dmgMore is never an affix: it comes from Ember lines, Awakenings, set and board entries, through the more layer (stats.ts moreMult).
  dmgMore: 'dmgMore',             // % multiplicative damage, in classes (MoreClass); this stat holds the unconditional product for display
  skillCrit: 'skillCrit',         // crit chance of Sunburst and Storm hits
  areaInc: 'areaInc',             // % radius and reach of tide skills
  dodgeWindow: 'dodgeWindow',     // % longer dodge invulnerability
  life: 'life',                   // flat life before lifeInc
  spiritRegen: 'spiritRegen',     // % faster spirit regeneration
  execute: 'execute',             // foot foes below this % life die to a strike; elites at half; bosses never
  riposteCrit: 'riposteCrit',     // added crit chance on ripostes
} as const
export type StatKey = keyof typeof STAT_KEYS

export const ATTR_KEYS = ['might', 'grace', 'lore', 'resolve'] as const
export type AttrKey = (typeof ATTR_KEYS)[number]

// ---------- conditional modifiers (0.19) ----------
// A Mod with `when` counts only while that condition holds. Self conditions come from combat state; target conditions are read
// only for an outgoing hit on that target; schoolN is the weapon school in hand (journey.weapon).
export const COND_IDS = [
  'healthy', 'wounded', 'guarding', 'fullStamina', 'stormReady', 'shielded', 'sailing',
  'afterParry', 'afterDodge', 'afterKill', 'afterSkill', 'afterHurt',
  'vsStaggered', 'vsElite', 'vsBoss', 'vsBeast', 'vsInvader', 'vsHealthy', 'vsWounded', 'rear', 'near', 'far', 'vsMarked',
  'school0', 'school1', 'school2', 'school3', 'school4', 'school5', 'school6',
] as const
export type CondId = (typeof COND_IDS)[number]
export const TARGET_CONDS: readonly CondId[] = ['vsStaggered', 'vsElite', 'vsBoss', 'vsBeast', 'vsInvader', 'vsHealthy', 'vsWounded', 'rear', 'near', 'far', 'vsMarked']

// more: only with stat 'dmgMore'. The entry joins the more layer (stats.ts moreMult) instead of the additive sum.
export interface StatMod { stat: StatKey; value: number; when?: CondId; more?: true }

// ---------- procs (0.19): an event fires an effect. Used by aspects, new uniques, set capstones and glyph words ----------
export const EVENT_IDS = [
  'hit', 'crit', 'kill', 'eliteKill', 'parry', 'riposte', 'dodge', 'block', 'hurt', 'stagger', 'takedown', 'skill', 'storm', 'heavy', 'lowLife', 'tick',
] as const
export type EventId = (typeof EVENT_IDS)[number]
// value meaning per effect: heal = % of max life; spirit, stamina, storm, offering, gold = flat; shield = seconds of tide shield;
// nova = % of the triggering strike (weapon power when the event has no strike) dealt to foes within 5 m;
// chain = % of the strike dealt to the nearest other foe within 8 m; stun = seconds of stagger on foes within 4 m;
// haste, fury, focus, ward = % bonus for 4 s (haste: moveSpeed and attackSpeed; fury: dmgInc; focus: critChance; ward: dmgRed).
export const EFFECT_IDS = [
  'heal', 'spirit', 'stamina', 'storm', 'shield', 'nova', 'chain', 'stun', 'haste', 'fury', 'focus', 'ward', 'offering', 'gold',
] as const
export type EffectId = (typeof EFFECT_IDS)[number]
export interface Proc { on: EventId; effect: EffectId; value: number; chance?: number; cooldown?: number } // chance 0..1 (default 1); cooldown in s

export const SLOTS = ['weapon', 'offhand', 'helm', 'chest', 'gloves', 'legs', 'boots', 'amulet', 'ring1', 'ring2'] as const
export type Slot = (typeof SLOTS)[number]

export const RARITIES_ORDER = ['normal', 'magic', 'rare', 'legendary', 'unique', 'set', 'ancestral'] as const // legendary (0.19) = rare + an aspect
export type Rarity = (typeof RARITIES_ORDER)[number]

export type BaseId = string        // e.g. 'w_macana', 'h_cap' (data.ts BASES)
export type AffixFamilyId = string // e.g. 'dmgInc', 'spirit' (data.ts AFFIX_FAMILIES)

export interface Implicit { stat: StatKey; value: number } // fixed, not rolled

export interface BaseDef {
  id: BaseId
  slot: Slot                       // ring bases carry 'ring1'; baseFitsSlot (data.ts) accepts ring2 too
  name: string
  reqLevel: number                 // equip gate: journey level >= reqLevel
  implicit?: { kind: 'weaponPower'; weaponIndex: number } | { kind: 'stat'; stat: StatKey; value: number }
  weaponSchool?: number            // index into catalog weapons (weapon slot only)
  icon: string                     // lucide-react icon name
  // 0.19
  tier?: number                    // 1..5 material tier inside its family (display and drop weighting)
  family?: string                  // BASE_FAMILIES id, e.g. 'helm_plate', 'w_macana', 'ring'
  weight?: ArmorWeight             // armour pieces and shields only
  armor?: number                   // armour at ilvl 1; itemArmor() in stats.ts scales it by ilvl
  extra?: readonly StatMod[]       // further fixed implicits (higher tiers)
  maxSockets?: number              // default: SOCKET_MAX[slot]
}
export type ArmorWeight = 'cloth' | 'hide' | 'plate'
// model: the gear-visual model key the family draws with (worn and as its inventory icon)
export interface BaseFamilyDef { id: string; slot: Slot; name: string; weight?: ArmorWeight; attr?: AttrKey; model?: string }

export type AffixSide = 'prefix' | 'suffix'
export type AffixKind =
  | 'pct' | 'flatSpirit' | 'flatStamina' | 'flatKill' | 'flatAttr' | 'flatArmor' | 'flatLife'
  | 'chance' | 'tenths' | 'smallPct' | 'bridge' | 'exec' // the last five are the tenet kinds (spec 3.5)

export interface AffixFamilyDef {
  id: AffixFamilyId
  side: AffixSide
  kind: AffixKind
  scale: number
  slots: readonly Slot[]
  stat?: StatKey                   // absent on a tenet that is a proc template or a bridge (it has no stat of its own)
  when?: CondId                    // 0.19: a conditional affix (e.g. dmgInc vsElite); its id differs from its stat
  label?: string                   // 0.19: tooltip text when the stat label alone is not enough
  // 0.24 generator rules (the validator ignores them, so an old item always loads). weight defaults to 100 (55 when conditional)
  weight?: number                  // pick weight inside fillAffixes
  minIlvl?: number                 // legal from this item level
  tags?: readonly AffixTag[]       // what the craft Focus can ask for and the loot filter can read
  group?: AffixGroup               // at most GROUP_LIMIT[group] of a group on one generated item
  retired?: true                   // never drops or rolls any more; the id stays valid and keeps working
  firstTier?: number               // tenets: floor on the rolled tier; the family is legal only from that tier's gate
  proc?: AffixProcTemplate         // a tenet that fires an effect on an event
  bridge?: AffixBridge             // a tenet that turns one stat into another
}
// Proc tenet: `on` fires `effect`. roll 'chance': the rolled N is the chance in % and `fixed` is the effect value;
// roll 'value': the rolled N is the effect value (kind tenths: N is in 0.1 s, so the effect value is N / 10) and the proc always fires.
export interface AffixProcTemplate { on: EventId; effect: EffectId; roll: 'value' | 'chance'; fixed: number; cooldown?: number }
// Bridge tenet: roll N adds N to `to` for every `per` of `from` (topAttr: the highest attribute total)
export interface AffixBridge { from: StatKey | 'topAttr'; per: number; to: StatKey }
export type AffixTag = 'off' | 'def' | 'spd' | 'res' | 'atr' | 'utl' | 'eco' | 'ten'
export type AffixGroup = 'cond_dmg' | 'cond_crit' | 'cond_def' | 'attr' | 'tenet'

export interface AffixRoll {
  family: AffixFamilyId
  side: AffixSide
  tier: number                     // 1..8 (8 = Greater, Ancestral only)
  value: number                    // rounded to 2 decimals
}

export interface ItemInstance {
  uid: string                      // crypto-safe random or `${Date.now()}-${n}` (deterministic in tests via injected rng)
  baseId: BaseId
  ilvl: number                     // 1..73
  rarity: Rarity
  affixes: AffixRoll[]             // prefix<=3 & suffix<=3; rare 4-6; magic 1-2; normal 0; unique/set: fixed modifiers + 0-2 rolled
  uniqueId?: string                // present iff rarity==='unique' (data.ts UNIQUES key)
  setId?: string                   // present iff rarity==='set' (data.ts SETS key)
  locked?: boolean                 // Pack lock; crafting respects it
  // 0.19 (all optional: a 0.18 item is valid as it is)
  junk?: boolean                   // marked for bulk salvage
  sockets?: (string | null)[]      // one entry per socket: a gem id, a glyph id, or null when empty
  aspect?: { id: string; roll: number } // legendary power; roll 0..1 between the aspect's lo and hi
  tempers?: TemperRoll[]           // at most 2, from different manual categories
  temperLeft?: number              // temper attempts left (starts at TEMPER_CHARGES)
  mw?: { rank: number; crits: number[] } // masterwork: rank 0..12; crits = affix indexes boosted at ranks 4, 8, 12
  // 0.24
  bq?: number                      // base quality 0..1 of the weapon power or armour roll; absent reads 0.5 (x1.00)
  uRolls?: number[]                // 0..1 per ranged unique mod (UniqueMod lo/hi); absent reads 0.5
  cx?: CraftHeat                   // crafts so far (absent = all zeros: an item that was found)
  sealed?: AffixFamilyId           // one affix family Chaos, Annul, Focus, Divine and the Ancestral rebuild skip
  brand?: { o: BrandOutcome; line?: string } // Ember Brand: set once, never undone; the item refuses every craft afterwards
  fav?: true                       // favourite: the loot filter and auto-salvage never take it
}
// pol, foc, enc: polishes, focuses, enchants; n: random crafts (the seed of craftRng); pend: the family an open Enchant offer would replace
export interface CraftHeat { pol: number; foc: number; enc: number; n: number; pend?: AffixFamilyId }
export type BrandOutcome = 'line' | 'socket' | 'overflow' | 'scar' | 'ash'
// 0.24: kills since the last hit of each kind. elite is the unique counter (kept from 0.23); a missing counter reads 0.
export interface PityState { elite: number; legendary?: number; set?: number; ancestral?: number; mythic?: number }
export interface TemperRoll { manual: string; index: number; value: number } // index into the manual's pool

// Spec 4.4: which drops are tagged and picked up on touch. Unset = All, and Smart has not been offered yet.
export const LOOT_FILTERS = ['all', 'smart', 'chase'] as const
export type LootFilter = (typeof LOOT_FILTERS)[number]

// Structural journey view used by items/* (so items/* never imports journey.ts).
export interface JourneyLike {
  equipped: Partial<Record<Slot, ItemInstance>>
  stash: ItemInstance[]
  inventory: Record<string, number>
  level: number
  pity: PityState
  foundUniques?: string[]          // 0.24: every unique id ever found (the spec calls it `seen`, but journey.seen already lists islands)
  // 0.24 wave 3 (spec 6, 8, 10); optional so a 0.23 save loads
  currents?: number[]              // owned path nodes of the Currents board (skills.ts BOARD ids 17-63)
  seats?: Partial<Record<SkillId, SkillSeat>>
  firstRun?: string[]              // first-run script steps done (fr_*), and the open reward mig_weapon of the save migration
  cache?: ItemInstance[]           // War Cache cards waiting to be picked, three to a cache (forge.ts claimCache)
  vendor?: VendorState
  lootFilter?: LootFilter
  armoryRev?: 2                    // set once migrateArmory2 has processed the save
  weapon?: number                  // weapon school in hand (schoolN conditions, main attribute)
  gold?: number                    // guanín: the 0.24 crafts charge a fee (forge.ts ForgeJourney carries it as a number)
  // 0.19 (sanitizeGear fills these on a 0.18 save)
  attrs?: Record<AttrKey, number>  // allocated attribute points; unspent = level - 1 - sum
  gearVault?: ItemInstance[]       // village vault for gear (GEAR_VAULT_MAX)
  codex?: Record<string, number>   // aspect id -> best roll stored (0..1)
  manuals?: string[]               // temper manuals learned
}

// Unique and set hook names (SPEC2 §15.3). Hook logic lives in items/uniques.ts (T1), which re-exports this type.
export const HOOK_IDS = [
  'parry_window_plus', 'riposte_x3', 'rear_bonus_1_5', 'sunburst_power_plus', 'storm_double',
  'block_full', 'slip_stamina', 'sail_speed_plus', 'xp_gold_split', 'shockwave_on_knock',
  'kill_pulse', 'life_on_kill', 'feint_refund_crit', 'tide_grapple_pulse',
] as const
export type HookId = (typeof HOOK_IDS)[number]

// lo and hi make a mod ranged: its value is lerp(lo, hi, item.uRolls[k]) for the k-th ranged mod; `value` then stays the centre
export interface UniqueMod extends StatMod { lo?: number; hi?: number }
export interface UniqueDef {
  id: string
  name: string
  baseId: BaseId                   // must exist in BASES; the item's base must match
  mods: readonly UniqueMod[]       // fixed modifiers (may be empty when the hook carries the effect)
  hook?: HookId                    // the 14 bespoke 0.17 hooks
  procs?: readonly Proc[]          // 0.19 uniques use procs and conditional mods instead of a bespoke hook
  text?: string                    // optional flavour line; the effect text is generated from mods and procs (labels.ts)
  mythic?: true                    // 0.24: a Mythic is a unique of this kind (a display tier, not a rarity id)
  minIlvl?: number                 // lowest item level it drops at (absent: the base's reqLevel decides)
  signature?: string               // a Mythic's special rule, shown as written (combat.ts implements it)
}

export interface SetDef {
  id: string
  name: string
  allowedBases: readonly BaseId[]  // 3 pieces (0.17 sets) or 5 pieces (0.19 sets)
  twoPiece: readonly StatMod[]     // applies at 2 worn pieces
  threePiece: readonly StatMod[]   // applies at 3 worn pieces, on top of twoPiece (cumulative)
  fivePiece?: readonly StatMod[]   // 0.19: applies at 5 worn pieces, cumulative
  capstone?: readonly Proc[]       // 0.19: active while every piece in allowedBases is worn
  text?: string                    // optional flavour line; the capstone text is generated from its procs
}

// Crafting materials and orbs. An orb is a material: OrbId is the orb_* material id (SPEC2 §7.4).
export const ORB_IDS = [
  'orb_transmute', 'orb_augment', 'orb_alchemy', 'orb_regal', 'orb_exalt',
  'orb_chaos', 'orb_annul', 'orb_scour', 'orb_ancestral', 'orb_divine',
] as const
export type OrbId = (typeof ORB_IDS)[number]
export const MATERIAL_IDS = [
  'tidestone', 'sigil_shard', 'ember_shard', ...ORB_IDS,
  // 0.19: prism adds a socket; essence pays an imprint; whetstone pays a temper; the three mw_* pay masterwork ranks 1-4, 5-8, 9-12
  'prism', 'essence', 'whetstone', 'mw_coral', 'mw_guanin', 'mw_sunstone',
] as const
export type MaterialId = (typeof MATERIAL_IDS)[number]

// ---------- the more layer (0.24, spec 2.3) ----------
// Every dmgMore source carries a class. Only the highest active positive entry of each class counts; negative entries always count.
export type MoreClass = 'weapon' | 'gear' | 'set' | 'board' | 'skill' | 'attr'
export type SkillId = 'surge' | 'sunburst' | 'call' | 'storm' | 'vision'
// restocks and caches bought since the last mission, the rack slots sold, and the rack's own seed
export interface VendorState { restocks: number; caches: number; taken: number[]; seed?: number }
export interface SkillSeat { v: 0 | 1 | 2; own: (1 | 2)[]; sup: [string | null, string | null] }
export interface MoreEntry { cls: MoreClass; source: string; value: number; when?: CondId; skill?: SkillId }

// ---------- 0.19 Armory definitions ----------
export type SocketKind = 'weapon' | 'armor' | 'jewelry' // which gem effect a slot uses
export const GEM_KINDS = ['jade', 'pearl', 'amber', 'obsidian', 'coral', 'larimar', 'guanin'] as const
export type GemKind = (typeof GEM_KINDS)[number]
export interface GemDef {
  id: string                       // gem_<kind>_<grade>, also the inventory stack id
  kind: GemKind
  grade: number                    // 1..5
  name: string
  reqLevel: number
  weapon: StatMod                  // effect in a weapon or off-hand socket
  armor: StatMod                   // effect in helm, chest or legs
  jewelry: StatMod                 // effect in amulet or ring
}
// Glyphs: an item holding one rite and one invocation is a glyph word. The rite earns Offering; the invocation spends it.
export interface RiteDef { id: string; name: string; tier: number; on: EventId; gain: number; cooldown?: number } // id glyph_r_*
export interface InvocationDef { id: string; name: string; tier: number; cost: number; effect: EffectId; value: number; cooldown: number } // id glyph_i_*

export const ASPECT_CATEGORIES = ['offensive', 'defensive', 'resource', 'mobility', 'utility'] as const
export type AspectCategory = (typeof ASPECT_CATEGORIES)[number]
export interface AspectDef {
  id: string
  name: string                     // "Aspect of ..." or "...'s Aspect"
  category: AspectCategory         // decides the slots (ASPECT_SLOTS in data)
  slots?: readonly Slot[]          // overrides the category's slots (data aspectSlots)
  mods?: readonly { stat: StatKey; lo: number; hi: number; when?: CondId; more?: true }[]
  proc?: { on: EventId; effect: EffectId; lo: number; hi: number; chance?: number; cooldown?: number }
  text?: string                    // optional flavour line. The effect text is generated from mods and proc (labels.ts), never typed here
}
export const TEMPER_CATEGORIES = ['weapons', 'offensive', 'defensive', 'utility', 'mobility', 'resource'] as const
export type TemperCategory = (typeof TEMPER_CATEGORIES)[number]
export interface TemperManualDef {
  id: string
  name: string
  category: TemperCategory
  slots: readonly Slot[]
  pool: readonly { stat: StatKey; lo: number; hi: number; when?: CondId }[] // 3 or 4 entries; a temper rolls one at random
}
