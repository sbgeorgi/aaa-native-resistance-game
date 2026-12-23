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
  { // amber fire against the violet-blue of first light
    name: 'Chamber of Dawn', overTint: 0x6a4a28, glow: 0, wall: 'coral-limestone-wall', floor: 'sandstone-ashlar', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.6, 3.4], wallTint: 0xe6e0d2, floorTint: 0xb2aca4, overlay: 0.06, wet: 0.36, water: 0, lava: 0,
    fire: 0xff8a30, cast: 0xffa858, accent: 0xffc766, moon: 0xc4c8ff, key: 0x8494f0, fog: 0x090d24, density: 0.029, haze: 0.011, mist: 0x2a305c, exposure: 1.2,
    hemi: [0x4a66c4, 0x1a141c, 0.46], power: 1, roots: false,
  },
  { // jade and slate under grey rain light
    name: 'Hall of Rain', overTint: 0x3d5a3a, glow: 0, wall: 'grey-ashlar-wall', floor: 'seaworn-tiles', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.4, 3.2], wallTint: 0xb4bab8, floorTint: 0xaaaeb0, overlay: 0.36, wet: 0.82, water: 0.05, lava: 0,
    fire: 0xffb470, accent: 0x5fe6d2, moon: 0x9ae4ee, key: 0x66c2c0, fog: 0x04141a, density: 0.032, haze: 0.017, mist: 0x1a4a50, exposure: 1.3,
    hemi: [0x2e8e94, 0x0c1216, 0.64], power: 0.9, roots: true,
  },
  { // green canopy light, earth-ochre fire
    name: 'Root Sanctuary', overTint: 0x4c6a1e, glow: 0, wall: 'mossy-wall', floor: 'leaf-mud-floor', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.8, 3.2], wallTint: 0xbeb8ae, floorTint: 0xaea294, overlay: 0.44, wet: 0.46, water: 0, lava: 0,
    fire: 0xffa030, cast: 0xffb868, accent: 0xa6ff6a, moon: 0xc0f4a8, key: 0x8cd894, fog: 0x040f0a, density: 0.033, haze: 0.014, mist: 0x16382c, exposure: 1.34,
    hemi: [0x2e8a72, 0x120f0a, 0.52], power: 1.05, roots: true,
  },
  { // drowned indigo, cyan spirit fire, violet openings
    name: 'Sunken Choir', overTint: 0x2a5a52, glow: 0, wall: 'barnacle-coral-wall', floor: 'seaworn-tiles', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.2, 3.6], wallTint: 0xb2b0ac, floorTint: 0xbcaa98, overlay: 0.16, wet: 0.94, water: 0.16, lava: 0,
    fire: 0x3fe0ff, cast: 0x9cc4e4, key: 0x8a78ff, accent: 0xa070ff, moon: 0x8c8cff, fog: 0x05071c, density: 0.033, haze: 0.017, mist: 0x2a2450, exposure: 1.5,
    hemi: [0x7068b8, 0x0c0c16, 0.68], power: 1.05, roots: false,
  },
  { // bone and rose salt under silver daylight
    name: 'Salt Archive', overTint: 0xd8ccd0, glow: 0, wall: 'coral-limestone-wall', floor: 'flagstone-floor', over: 'salt-crust', band: 'glyph-relief-band',
    scale: [4, 3.4], wallTint: 0xd4dbe6, floorTint: 0xcfc6c8, overlay: 0.42, wet: 0.24, water: 0, lava: 0,
    fire: 0xffbc84, accent: 0xff9cc0, moon: 0xe4eeff, key: 0xd8e4ff, fog: 0x121830, density: 0.024, haze: 0.011, mist: 0x46547e, exposure: 1.04,
    hemi: [0x7e9ce8, 0x2a2228, 0.48], power: 0.82, roots: false,
  },
  { // night indigo and gold
    name: 'Star Temple', overTint: 0x26264a, glow: 3, wall: 'stacked-slate-wall', floor: 'star-slate', over: 'lichen-moss-rock', band: 'glyph-relief-band',
    scale: [3.6, 4], wallTint: 0xaaa8b4, floorTint: 0xc4c0c6, overlay: 0, wet: 0.66, water: 0, lava: 0,
    fire: 0xffc85a, accent: 0x9fb4ff, moon: 0x9a88ff, key: 0x6a70ee, fog: 0x07071c, density: 0.026, haze: 0.012, mist: 0x1c1c48, exposure: 1.42,
    hemi: [0x5a60b0, 0x141220, 0.74], power: 1, roots: false,
  },
  { // black rock, ember below, cold smoke above
    name: 'Heart of Ash', overTint: 0x3a302c, glow: 1.9, wall: 'basalt-rock-wall', floor: 'basalt-lava-floor', over: 'leaf-mud-floor', band: 'glyph-relief-band',
    scale: [3.6, 3.6], wallTint: 0x747f8e, floorTint: 0xa0a2a6, overlay: 0.04, wet: 0.26, water: 0, lava: 1,
    fire: 0xff7428, cast: 0xffa878, accent: 0xffb23a, moon: 0xff8a50, key: 0x6c88b8, fog: 0x0a080d, density: 0.028, haze: 0.013, mist: 0x2c1618, exposure: 1.4,
    hemi: [0x35688c, 0x1c0c08, 0.66], power: 1, roots: false,
  },
  { // cold steel blue, red seals, hard torchlight
    name: 'Iron Vault', overTint: 0x6a2e14, glow: 0, wall: 'stacked-slate-wall', floor: 'iron-hall-tiles', over: 'leaf-mud-floor', band: 'glyph-relief-band',
    scale: [3, 3.6], wallTint: 0x8c9ab6, floorTint: 0x929cb0, overlay: 0.14, wet: 0.42, water: 0, lava: 0,
    fire: 0xffa448, cast: 0xffc89c, accent: 0xff4a3a, moon: 0xb4c8e8, key: 0x86a4e4, fog: 0x070a14, density: 0.029, haze: 0.016, mist: 0x182c50, exposure: 1.38,
    hemi: [0x6480b8, 0x0e121c, 0.76], power: 1.25, roots: false,
  },
]
