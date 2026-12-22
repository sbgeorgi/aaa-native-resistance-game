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
  accent: number // altar, sigils
  moon: number // shafts over the guardian and the font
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
    scale: [3.6, 3.4], wallTint: 0xf2dcb8, floorTint: 0xc8ae8a, overlay: 0.06, wet: 0.14, water: 0, lava: 0,
    fire: 0xff9a40, accent: 0xffc766, moon: 0xffdca0, fog: 0x140f10, density: 0.022, haze: 0.022, mist: 0x6b5040, exposure: 1.12,
    hemi: [0x8e90b4, 0x2a1c12, 0.4], power: 1, roots: false,
  },
  { // cold jade and grey, streaming wet
    name: 'Hall of Rain', overTint: 0x3d5a3a, glow: 0, wall: 'grey-ashlar-wall', floor: 'seaworn-tiles', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.4, 3.2], wallTint: 0x94bcb0, floorTint: 0x8cb4b0, overlay: 0.36, wet: 0.82, water: 0.05, lava: 0,
    fire: 0xffc486, accent: 0x5fe6d2, moon: 0x8fdcf0, fog: 0x07171a, density: 0.028, haze: 0.038, mist: 0x2e5a5c, exposure: 1.16,
    hemi: [0x4f98a6, 0x0c1a18, 0.62], power: 0.9, roots: true,
  },
  { // deep green, moss everywhere, warm fire against it
    name: 'Root Sanctuary', overTint: 0x4c6a1e, glow: 0, wall: 'mossy-wall', floor: 'leaf-mud-floor', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.8, 3.2], wallTint: 0xc2c49a, floorTint: 0xb9ad8a, overlay: 0.62, wet: 0.34, water: 0, lava: 0,
    fire: 0xffb04a, accent: 0xa6ff6a, moon: 0xd2f2a0, fog: 0x0c1408, density: 0.027, haze: 0.036, mist: 0x45592a, exposure: 1.18,
    hemi: [0x86a862, 0x18160a, 0.4], power: 1.05, roots: true,
  },
  { // drowned blue, spirit fire, no warmth
    name: 'Sunken Choir', overTint: 0x2a5a52, glow: 0, wall: 'barnacle-coral-wall', floor: 'seaworn-tiles', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.2, 3.6], wallTint: 0x93a8a6, floorTint: 0x8496b0, overlay: 0.16, wet: 0.94, water: 0.16, lava: 0,
    fire: 0x3fe0ff, accent: 0xa070ff, moon: 0x8c8cff, fog: 0x070a22, density: 0.03, haze: 0.034, mist: 0x24386e, exposure: 1.2,
    hemi: [0x6a50d0, 0x0a0a20, 0.8], power: 1.05, roots: false,
  },
  { // bone white and rose salt, silver daylight
    name: 'Salt Archive', overTint: 0xd8ccd0, glow: 0, wall: 'coral-limestone-wall', floor: 'flagstone-floor', over: 'salt-crust', band: 'glyph-relief-band',
    scale: [4, 3.4], wallTint: 0xd4dbe6, floorTint: 0xcfc6c8, overlay: 0.42, wet: 0.06, water: 0, lava: 0,
    fire: 0xffc890, accent: 0xff9cc0, moon: 0xe4eeff, fog: 0x1a1c26, density: 0.02, haze: 0.018, mist: 0x8a8ea6, exposure: 1.02,
    hemi: [0xb6c2e0, 0x2c2630, 0.46], power: 0.82, roots: false,
  },
  { // night indigo, gold stars in the floor
    name: 'Star Temple', overTint: 0x26264a, glow: 3, wall: 'stacked-slate-wall', floor: 'star-slate', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.6, 4], wallTint: 0x808ce0, floorTint: 0xf0ecff, overlay: 0, wet: 0.5, water: 0, lava: 0,
    fire: 0xffd27a, accent: 0x9fb4ff, moon: 0x9a88ff, fog: 0x0a0a1e, density: 0.022, haze: 0.024, mist: 0x262470, exposure: 1.3,
    hemi: [0x6668ff, 0x1c1640, 0.95], power: 1, roots: false,
  },
  { // black rock, red glow from below
    name: 'Heart of Ash', overTint: 0x3a302c, glow: 1.9, wall: 'basalt-rock-wall', floor: 'basalt-lava-floor', over: 'leaf-mud-floor', band: 'glyph-relief-band',
    scale: [3.6, 3.6], wallTint: 0x8e8a8e, floorTint: 0xb0aaa8, overlay: 0.04, wet: 0.05, water: 0, lava: 1,
    fire: 0xff8c48, accent: 0xffb23a, moon: 0xff9a60, fog: 0x100708, density: 0.022, haze: 0.024, mist: 0x4e1e12, exposure: 1.14,
    hemi: [0x6c6c94, 0x3a1006, 0.65], power: 1, roots: false,
  },
  { // iron and rust, hard torchlight, red seals
    name: 'Iron Vault', overTint: 0x6a2e14, glow: 0, wall: 'stacked-slate-wall', floor: 'iron-hall-tiles', over: 'leaf-mud-floor', band: 'glyph-relief-band',
    scale: [3, 3.6], wallTint: 0x8a9ab8, floorTint: 0xb08c7c, overlay: 0.14, wet: 0.3, water: 0, lava: 0,
    fire: 0xffb466, accent: 0xff4a3a, moon: 0xb4c8e8, fog: 0x090a10, density: 0.024, haze: 0.022, mist: 0x2a3446, exposure: 1.14,
    hemi: [0x5c82c8, 0x14100e, 0.95], power: 1.25, roots: false,
  },
]
