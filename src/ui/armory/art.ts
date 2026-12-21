// Armory 2 painted item art manifest (shared by both mockups). Files live in public/armory2 (webp, alpha-matted, trimmed, centred on a square).
// Contract: every lookup returns null when no painted art exists (Toledo sabre, plate helm/legs, boots, glyphs, manuals, ...) and the caller then
// falls back to the existing path: ItemIcon (3D snapshot) for gear, StackIcon (inline SVG) for stackables. Art is by archetype, not per base:
// rarity is carried by the frame, so one icon serves many bases. Built by tideborn-ui-runs/_tools/armory2_art.py (sources and cultural filter in
// _synthesis/build/art.md).
import { BASE_BY_ID } from '@/game/items'

const ROOT = '/armory2'

// Painted gear and gems/materials/provisions; 256 px each, and a 512 px hero twin for the names in HERO.
export type IconName =
  | 'amber-emerald-cut' | 'bronze-sun-buckler' | 'carved-jade-ring' | 'casabe-bread' | 'cassava-roots'
  | 'conch-horn-collar' | 'coral-red-gem' | 'cotton-rope-coil' | 'feather-bundle-charm' | 'feather-mantle' | 'feathered-headdress'
  | 'feathered-spear' | 'guanin-coins' | 'guanin-sun-ingot' | 'guava-halved' | 'hardwood-bundle' | 'healing-leaf-bundle'
  | 'heron-feather-charm' | 'hunting-bow' | 'jade-cemi-pendant' | 'jade-cluster' | 'jade-grip-flint-dagger' | 'jade-runestone'
  | 'jade-serpent-ring' | 'jaguar-pelt-harness' | 'larimar-teardrop-gem' | 'nautilus-shell' | 'obsidian-shards' | 'obsidian-signet-ring'
  | 'pearl-copper-ring' | 'pearl-filigree-pendant' | 'queen-conch' | 'reef-fish' | 'reef-whetstone' | 'ruby-filigree-ring'
  | 'scaled-cuirass' | 'sea-crystal-cluster' | 'shell-bracers' | 'spirit-pearl' | 'sun-face-obsidian-shield' | 'sun-signet-ring'
  | 'sun-star-amulet' | 'sunfire-atlatl' | 'sunfire-macana' | 'sunstone-amber-cluster' | 'teal-tide-gem' | 'tidecall-pearl-staff'
  | 'turquoise-teardrop-pendant' | 'tusk-fur-bracers' | 'violet-crystal-shard' | 'woven-fringe-skirt'

export type OrbName =
  | 'ember-stone-orb' | 'lava-crystal-orb' | 'pearl-radiance-orb' | 'rune-glass-orb'
  | 'storm-crystal-orb' | 'storm-vein-orb' | 'sun-gold-orb' | 'sunburst-crystal-orb' | 'tide-swirl-orb'

// icons with a 512 px twin (every orb has one)
const HERO: ReadonlySet<IconName> = new Set<IconName>([
  'bronze-sun-buckler', 'casabe-bread', 'cassava-roots', 'conch-horn-collar', 'cotton-rope-coil', 'feather-bundle-charm', 'feathered-headdress',
  'feathered-spear', 'guanin-coins', 'guanin-sun-ingot', 'guava-halved', 'hardwood-bundle', 'healing-leaf-bundle', 'heron-feather-charm',
  'hunting-bow', 'jade-cemi-pendant', 'jade-cluster', 'jade-grip-flint-dagger', 'nautilus-shell', 'obsidian-shards', 'obsidian-signet-ring',
  'pearl-filigree-pendant', 'queen-conch', 'reef-fish', 'scaled-cuirass', 'sea-crystal-cluster', 'sun-face-obsidian-shield', 'sun-star-amulet',
  'sunfire-atlatl', 'sunfire-macana', 'sunstone-amber-cluster', 'tidecall-pearl-staff', 'turquoise-teardrop-pendant', 'violet-crystal-shard',
])

export interface ArtRef {
  name: IconName | OrbName
  /** 256 px webp, always present */
  src: string
  /** 512 px webp for hero or large use; undefined when the source art is too small to hold it */
  hero?: string
}

const icon = (name: IconName): ArtRef => ({ name, src: `${ROOT}/icons/${name}.webp`, hero: HERO.has(name) ? `${ROOT}/icons/${name}-512.webp` : undefined })
const orb = (name: OrbName): ArtRef => ({ name, src: `${ROOT}/orbs/${name}.webp`, hero: `${ROOT}/orbs/${name}-512.webp` })

// ---------- gear: unique id > base id > base family ----------
// Family = BaseDef.family (BASE_FAMILIES id); 0.19 grid bases (`helm_plate_3`) and the 0.17 bases (`h_helm`) resolve through it.
// Missing on purpose (cultural filter, see art.md): w_toledo (sabre), helm_plate, legs_plate, every boots family.
const FAMILY_ART: Readonly<Record<string, IconName>> = {
  w_tidecall: 'tidecall-pearl-staff',
  w_macana: 'sunfire-macana',
  w_azagaya: 'feathered-spear',
  w_guayacan: 'hunting-bow',
  w_pedernal: 'jade-grip-flint-dagger',
  w_atlatl: 'sunfire-atlatl',
  off_shield: 'sun-face-obsidian-shield',
  off_buckler: 'bronze-sun-buckler',
  off_totem: 'feather-bundle-charm',
  helm_cloth: 'feathered-headdress',
  helm_hide: 'feathered-headdress',
  chest_cloth: 'feather-mantle',
  chest_hide: 'jaguar-pelt-harness',
  chest_plate: 'scaled-cuirass',
  gloves_cloth: 'tusk-fur-bracers',
  gloves_hide: 'tusk-fur-bracers',
  gloves_plate: 'shell-bracers', // studded bracers stand in for the rejected European gauntlet
  legs_cloth: 'woven-fringe-skirt',
  legs_hide: 'woven-fringe-skirt',
}
// Jewellery is not a grid: each of the 10 amulets and 12 rings is its own base id.
const BASE_ART: Readonly<Record<string, IconName>> = {
  a_shell: 'conch-horn-collar', a_tooth: 'turquoise-teardrop-pendant', a_pearl: 'pearl-filigree-pendant', a_feather: 'heron-feather-charm',
  a_guanin_disc: 'sun-star-amulet', a_jaguar_fang: 'jade-cemi-pendant', a_cemi: 'jade-cemi-pendant', a_sunstone: 'sun-star-amulet',
  a_storm_eye: 'turquoise-teardrop-pendant', a_ancestor: 'jade-cemi-pendant',
  r_brass: 'sun-signet-ring', r_coral: 'ruby-filigree-ring', r_jade: 'carved-jade-ring', r_ember: 'ruby-filigree-ring', r_shell: 'pearl-copper-ring',
  r_bone: 'sun-signet-ring', r_obsidian: 'obsidian-signet-ring', r_pearl: 'pearl-copper-ring', r_guanin: 'sun-signet-ring',
  r_serpent: 'jade-serpent-ring', r_sun: 'sun-signet-ring', r_ancestor: 'jade-serpent-ring',
}
// Uniques whose name or base reads clearly as one painted object; any other unique falls through to its base.
const UNIQUE_ART: Readonly<Record<string, IconName>> = {
  sunfire_crown: 'feathered-headdress', stormwake_cloak: 'feather-mantle', jawbreaker_macana: 'sunfire-macana', ceiba_heartmaul: 'sunfire-macana',
  sunthrower_atlatl: 'sunfire-atlatl', windstring_bow: 'hunting-bow', reefcaller_staff: 'tidecall-pearl-staff', waspsting_buckler: 'bronze-sun-buckler',
  bulwark_cemi: 'sun-face-obsidian-shield', thornback_aegis: 'sun-face-obsidian-shield', hutia_fang_azagaya: 'feathered-spear',
  wavepiercer_azagaya: 'feathered-spear', rearhook_azagaya: 'feathered-spear', far_sky_feather: 'heron-feather-charm', guanin_sun_disc: 'sun-star-amulet',
  cemi_of_whispers: 'jade-cemi-pendant', tidepool_pearl_ring: 'pearl-copper-ring', ancestor_bones_ring: 'jade-serpent-ring', unbroken_ring: 'sun-signet-ring',
  slipknot_ring: 'obsidian-signet-ring', last_breath_cuirass: 'scaled-cuirass', ceiba_shade_coat: 'jaguar-pelt-harness',
}

/** Painted art for a gear item, or null (use ItemIcon). Accepts an ItemInstance or any { baseId, uniqueId? }. */
export function gearArt(item: { baseId: string; uniqueId?: string | null }): ArtRef | null {
  const name = (item.uniqueId ? UNIQUE_ART[item.uniqueId] : undefined) ?? BASE_ART[item.baseId] ?? FAMILY_ART[BASE_BY_ID[item.baseId]?.family ?? '']
  return name ? icon(name) : null
}

// ---------- stackables: orbs, materials, gems, supplies ----------
// Orbs map one to one onto ORB_IDS by what the orb does (rarity ladder warm to gold, chaos violet, annul/scour dark).
const STACK_ART: Readonly<Record<string, ArtRef>> = {
  orb_transmute: orb('tide-swirl-orb'),
  orb_augment: orb('rune-glass-orb'),
  orb_alchemy: orb('sunburst-crystal-orb'),
  orb_regal: orb('sun-gold-orb'),
  orb_exalt: orb('pearl-radiance-orb'),
  orb_chaos: orb('storm-vein-orb'),
  orb_annul: orb('storm-crystal-orb'),
  orb_scour: orb('ember-stone-orb'),
  orb_ancestral: orb('lava-crystal-orb'),
  orb_divine: orb('pearl-radiance-orb'), // nine paintings, ten orbs: hue-shifted in character.css and forge-ops.css
  // materials (MATERIAL_IDS)
  tidestone: icon('teal-tide-gem'), sigil_shard: icon('violet-crystal-shard'), ember_shard: icon('sunstone-amber-cluster'),
  prism: icon('sea-crystal-cluster'), whetstone: icon('reef-whetstone'),
  mw_coral: icon('coral-red-gem'), mw_guanin: icon('guanin-sun-ingot'), mw_sunstone: icon('amber-emerald-cut'),
  // supplies and trade goods (catalog.ts items)
  reef_fish: icon('reef-fish'), guava: icon('guava-halved'), bread: icon('casabe-bread'), leaf: icon('healing-leaf-bundle'),
  yuca: icon('cassava-roots'), cord: icon('cotton-rope-coil'), wood: icon('hardwood-bundle'), shard: icon('obsidian-shards'),
  jade: icon('jade-cluster'), conch: icon('queen-conch'), shell: icon('nautilus-shell'), pearl: icon('spirit-pearl'),
  charm: icon('heron-feather-charm'), sunbird: icon('feather-bundle-charm'), knot: icon('sunstone-amber-cluster'),
}
// Gems are gem_<kind>_<grade 1..5>; grade shows in the frame and pips, not in the painting.
const GEM_ART: Readonly<Record<string, IconName>> = {
  jade: 'jade-runestone', pearl: 'spirit-pearl', amber: 'amber-emerald-cut', obsidian: 'obsidian-shards',
  coral: 'coral-red-gem', larimar: 'larimar-teardrop-gem', guanin: 'guanin-coins',
}
const GEM_RE = /^gem_([a-z]+)_[1-5]$/

/** Painted art for a stack id (orb, material, gem, supply), or null (use StackIcon / the supply icon). */
export function stackArt(id: string): ArtRef | null {
  const gem = GEM_RE.exec(id)
  if (gem) return GEM_ART[gem[1]] ? icon(GEM_ART[gem[1]]) : null
  return STACK_ART[id] ?? null
}

// ---------- materials (panel textures) and ornaments ----------
export const ARMORY_MATERIALS = {
  /** 1024 px seamless, blotches flattened: Mockup A panel body, under 40% opacity */
  obsidianSlate: `${ROOT}/materials/obsidian-slate.webp`,
  /** 640 px stepped-fret + sun frieze: A rails; colour only */
  bronzeFrieze: `${ROOT}/materials/bronze-frieze.webp`,
  /** 512 px seamless dark leather: A wells, B title menu at 6% */
  leatherDark: `${ROOT}/materials/leather-dark.webp`,
} as const

export const ARMORY_ORNAMENTS = {
  /** 80x80 viewBox sun crest, stroke #c2a263 (the chrome-gold cap): A header, B title and Tide Path header only */
  sunCrest: `${ROOT}/ornaments/sun-crest.svg`,
} as const
