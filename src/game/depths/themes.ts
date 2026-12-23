// The one look table of the eight temples, indexed by site. Surface ids are those of public/depths/tex.
// Tuned under (keep these, or the eight drift): ACES with theme.exposure; FogExp2(fog, density) with fog as background;
// HemisphereLight(...hemi); one shadowed DirectionalLight(moon, 0.55); RoomEnvironment at environmentIntensity 0.22;
// UnrealBloomPass(half size, 0.2, 0.28, 0.95) after MistPass; stone(): scale[0|1], wallTint|floorTint, over =
// surfaces[over] if loaded, and overTint, overlay, wet, lava, glow as they stand here.
export type DepthTheme = {
  name: string
  wall: string
  floor: string
  over: string // surface that climbs over the stone, if the temple loads it
  overTint: number // else the overlay is painted in this colour: moss, silt, salt, soot, rust
  band: string // carved frieze
  scale: [number, number] // metres covered by one tile of wall and floor
  wallTint: number
  floorTint: number
  overlay: number // 0..1, how far the overlay climbs
  wet: number // puddles, damp and drip rings
  water: number // metres of standing water in the lower rooms
  lava: number // heat in the floor joints, and light out of the pits
  fire: number // flames, braziers
  cast?: number // the light they throw on the stone, when it should be paler than the flame
  accent: number // altar, sigils
  moon: number // shafts over the guardian and the font
  key?: number // a pool over the middle of every room but the entry and the warden's, so the floor and who stands on it read
  fog: number // FogExp2 colour, also the background
  density: number // FogExp2 density
  haze: number // ground-mist density of MistPass
  mist: number // ground-mist colour
  exposure: number
  hemi: [sky: number, ground: number, intensity: number] // the floor under the light field: no pixel goes dead black
  power: number // torch strength in the bake
  glow: number // strength of the floor's emissive map, where it has one
  roots: boolean
}

export const DEPTH_THEMES: readonly DepthTheme[] = [
  { // warm amber gold, dry
    name: 'Chamber of Dawn', overTint: 0x6a4a28, glow: 0, wall: 'coral-limestone-wall', floor: 'sandstone-ashlar', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.6, 3.4], wallTint: 0xe6e0d2, floorTint: 0xb2aca4, overlay: 0.06, wet: 0.36, water: 0, lava: 0,
    fire: 0xff9a40, accent: 0xffc766, moon: 0xffdca0, key: 0xffa45c, fog: 0x0a1022, density: 0.022, haze: 0.016, mist: 0x28365e, exposure: 1.23,
    hemi: [0x4a80c8, 0x1a1a22, 0.65], power: 1, roots: false,
  },
  { // cold jade and grey, streaming wet
    name: 'Hall of Rain', overTint: 0x3d5a3a, glow: 0, wall: 'grey-ashlar-wall', floor: 'seaworn-tiles', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.4, 3.2], wallTint: 0xb4bab8, floorTint: 0xaaaeb0, overlay: 0.36, wet: 0.82, water: 0.05, lava: 0,
    fire: 0xffc486, accent: 0x5fe6d2, moon: 0x8fdcf0, key: 0xffc890, fog: 0x071417, density: 0.028, haze: 0.024, mist: 0x1c4a54, exposure: 1.36,
    hemi: [0x3a98a4, 0x101418, 0.74], power: 0.9, roots: true,
  },
  { // deep green, moss everywhere, warm fire against it
    name: 'Root Sanctuary', overTint: 0x4c6a1e, glow: 0, wall: 'mossy-wall', floor: 'leaf-mud-floor', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.8, 3.2], wallTint: 0xbeb8ae, floorTint: 0xaea294, overlay: 0.44, wet: 0.46, water: 0, lava: 0,
    fire: 0xffb04a, cast: 0xffc890, accent: 0xa6ff6a, moon: 0xd2f2a0, key: 0xffc078, fog: 0x0a1409, density: 0.027, haze: 0.022, mist: 0x1e4238, exposure: 1.46,
    hemi: [0x3e94a4, 0x15130f, 0.59], power: 1.05, roots: true,
  },
  { // drowned blue, spirit fire, no warmth
    name: 'Sunken Choir', overTint: 0x2a5a52, glow: 0, wall: 'barnacle-coral-wall', floor: 'seaworn-tiles', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.2, 3.6], wallTint: 0xb2b0ac, floorTint: 0xbcaa98, overlay: 0.16, wet: 0.94, water: 0.16, lava: 0,
    fire: 0x3fe0ff, cast: 0xd2c8d4, key: 0xffa070, accent: 0xa070ff, moon: 0x8c8cff, fog: 0x070a1e, density: 0.03, haze: 0.022, mist: 0x382c40, exposure: 1.56,
    hemi: [0x9088a8, 0x0e0e16, 0.78], power: 1.05, roots: false,
  },
  { // bone white and rose salt, silver daylight
    name: 'Salt Archive', overTint: 0xd8ccd0, glow: 0, wall: 'coral-limestone-wall', floor: 'flagstone-floor', over: 'salt-crust', band: 'glyph-relief-band',
    scale: [4, 3.4], wallTint: 0xd4dbe6, floorTint: 0xcfc6c8, overlay: 0.42, wet: 0.24, water: 0, lava: 0,
    fire: 0xffc890, accent: 0xff9cc0, moon: 0xe4eeff, key: 0xffdcb8, fog: 0x141a2e, density: 0.02, haze: 0.016, mist: 0x46547e, exposure: 1.07,
    hemi: [0x7e9ce8, 0x2a2628, 0.54], power: 0.82, roots: false,
  },
  { // night indigo, gold stars in the floor
    name: 'Star Temple', overTint: 0x26264a, glow: 3, wall: 'stacked-slate-wall', floor: 'star-slate', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.6, 4], wallTint: 0xaaa8b4, floorTint: 0xc4c0c6, overlay: 0, wet: 0.66, water: 0, lava: 0,
    fire: 0xffd27a, accent: 0x9fb4ff, moon: 0x9a88ff, key: 0xffc070, fog: 0x0a0a1e, density: 0.022, haze: 0.018, mist: 0x222240, exposure: 1.48,
    hemi: [0x767ab8, 0x161420, 0.89], power: 1, roots: false,
  },
  { // black rock, red glow from below
    name: 'Heart of Ash', overTint: 0x3a302c, glow: 1.9, wall: 'basalt-rock-wall', floor: 'basalt-lava-floor', over: 'leaf-mud-floor', band: 'glyph-relief-band',
    scale: [3.6, 3.6], wallTint: 0x747f8e, floorTint: 0xa0a2a6, overlay: 0.04, wet: 0.26, water: 0, lava: 1,
    fire: 0xff8c48, cast: 0xffd2b0, accent: 0xffb23a, moon: 0xff9a60, key: 0xff9458, fog: 0x0d0a0e, density: 0.022, haze: 0.018, mist: 0x34181a, exposure: 1.44,
    hemi: [0x3a7ca0, 0x1c100c, 0.78], power: 1, roots: false,
  },
  { // iron and rust, hard torchlight, red seals
    name: 'Iron Vault', overTint: 0x6a2e14, glow: 0, wall: 'stacked-slate-wall', floor: 'iron-hall-tiles', over: 'leaf-mud-floor', band: 'glyph-relief-band',
    scale: [3, 3.6], wallTint: 0x8c9ab6, floorTint: 0x929cb0, overlay: 0.14, wet: 0.42, water: 0, lava: 0,
    fire: 0xffb466, cast: 0xffd8b0, accent: 0xff4a3a, moon: 0xb4c8e8, key: 0xffb478, fog: 0x090a10, density: 0.024, haze: 0.022, mist: 0x182c50, exposure: 1.40,
    hemi: [0x7894c4, 0x10141e, 0.92], power: 1.25, roots: false,
  },
]
