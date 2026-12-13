# Tideborn: Isles of Resistance

A playable, unified React, TypeScript, and Three.js adaptation of **Tideborn** and **Araya** from [the original game repository](https://github.com/sbgeorgi/aaa-native-resistance-game). The original revision used here is `2280a198bb1e4508078cec1d06563ece3dc33690`.

## Play

```sh
npm ci
npm run dev
```

Select **Enter world**. A WebGL 2 browser is required for the real-time world. The atlas, journal, inventory, field guide, and campaign hub work independently of the renderer. All game assets and fonts are served locally. No account or API key is required.

For deployment, run `npm run build` and serve the complete `dist` directory over HTTP, including `art/`, `textures/`, and `models/`.

## The unified world

- **Six islands:** Yara, Cayama, and Itabo join Aroa, Maruva, and Itana in one navigable archipelago. The six settlements contain 74 dwellings, including Aroa's expanded 38-home harbor quarter.
- **A complete campaign:** twelve landings, 46 invaders, six named commanders, allied defenders, defeat, recovery, victory, and post-campaign exploration.
- **A living shore:** elders, roaming fishers, weavers, boatbuilders, seabirds, sea turtles, and a fictional luminous reef guardian.
- **Distinct equipment:** the bow has long reach and physical arrow projectiles; the club delivers heavier close-range hits; the conch charm channels Tidecall. Sunburst is a separate area ability with a cooldown.
- **A persistent inventory:** three equipment types, guava, cotton cord, and sunstone rewards. Equip, eat, deposit, and withdraw. Village chests open the same shared cache available from the campaign interface.
- **Six quest lines:** speak with an elder, repel landings, discover islands, awaken shrines, provision the harbor, and encounter the reef guardian. Quest rewards can be claimed only once.
- **Travel:** walk, sprint, swim, board a canoe, pilot a caravel, or take a landed launch. The atlas supports landmark waypoints and fast travel to visited or liberated islands.
- **Progress migration:** when no unified save exists, compatible original `tideborn:journey:1` and `araya.v1` saves on the same origin contribute their defense and shrine milestones. Original save keys are never deleted. Vessels and positions are reset to valid locations in the enlarged world.

## Controls

| Input | Action |
| --- | --- |
| WASD / touch stick | Move or steer |
| Drag / arrow keys | Look around |
| Shift / Space | Sprint / jump |
| Click or F | Use equipped weapon |
| 1, 2, 3 | Equip bow, charm, or club, if carried |
| Q | Sunburst |
| E | Talk, gather, commune, board, disembark, or open a cache |
| V | First- or third-person view |
| M / J / I | Map / journal / inventory |
| Escape / P | Pause |
| ? | Controls |

Settings and progress are saved to this browser's local storage. Mobile has a touch stick and action buttons. Audio is optional and starts only after user interaction.

## Art and rendering

The cinematic campaign imagery is **pre-rendered, generated key art**, not a screenshot of the 3D renderer. Gameplay is a separate, fully interactive real-time scene. This is an expanded browser-game prototype, not a commercial AAA production or a GTA-sized city.

Four headless Blender MCP passes produced two detail levels of the turtle, equipment, cache, and open-door palm house. The detailed house has modeled irregular eaves, exposed rafters, woven walls, and image-based surface and normal maps. The game also incorporates Araya's harbor props, weaving workshops, and architecture, together with Tideborn's animated figures, boats, terrain, and campaign simulation.

Rendering changes include a panoramic island horizon, sky reflections in the ocean, textured palm bark, filmic tone mapping, material-batched settlement geometry, instanced foliage and seabirds, spatially indexed collisions, one-draw rigid-skin animation per actor, distance-based detail, and adaptive rendering resolution. The compact profile uses a cheaper water shader and reduced ship detail. In the opening-view checks, draw submissions fell from 121 before the batching pass to 66 after it.

**160 FPS is a selectable target, not a verified performance result.** Frame rate depends on hardware, resolution, browser, and monitor refresh rate. Settings can display actual measured FPS. The sandbox only provides software rasterization; its measured frame timings are in `checks/performance.json`. Dedicated GPU testing is still required.

## Blender pipeline

The models are checked in. Blender is not needed to play or build the website. For optional regeneration, use an isolated Python 3.11 environment with Blender's required native graphics libraries installed:

```sh
python -m venv .forge
source .forge/bin/activate
pip install bpy==4.2.13 blender-mcp==1.9.1 numpy==1.26.4 pillow
python tools/bake_textures.py
TIDEBORN_ART_PASS=silhouette python tools/blender_mcp_build.py tools/island_craft.py
TIDEBORN_ART_PASS=finish python tools/blender_mcp_build.py tools/island_craft.py
TIDEBORN_ART_PASS=silhouette python tools/blender_mcp_build.py tools/architecture.py
TIDEBORN_ART_PASS=finish python tools/blender_mcp_build.py tools/architecture.py
```

The original repository's in-process Blender MCP bridge invokes the registered `execute_blender_code` tool with local authored scripts. No listening Blender control server is required. Exports are standard, uncompressed GLB files; Draco is not required.

## Verification

```sh
npx tsc --noEmit
npm run build
npx playwright install --with-deps chromium
# With the dev server running on localhost:5173:
node tools/check.mjs
node tools/campaign-check.mjs
node tools/edge-check.mjs
node tools/benchmark.mjs
```

`tools/check.mjs` exercises the rendered UI, mobile layout, save restoration, equipment, storage, quest rewards, real-time movement, pause/resume, and fast travel. Set `TIDE_URL` to run the same UI checks against a production preview.

`tools/campaign-check.mjs` uses fixed simulation steps and repositioning between independent scenarios. It checks all six battles and shrine climbs, NPC conversations, supply collection, the cache, sailing, spirit interaction, victory, defeat, and recovery. It is a systems test, not a timed human playthrough.

Screenshots and test reports are in `checks/`.

`tools/edge-check.mjs` additionally verifies importing both legacy saves, safe campaign reset, native fullscreen, the high-quality renderer, touch-joystick movement, and recovery when WebGL is unavailable. Both UI test suites passed against the production build.

## Historical framing

The setting is an original fictional Caribbean archipelago inspired by the early sixteenth century. The field guide distinguishes historical context from fictional characters, powers, mythology, and events. It does not present the game's spiritual systems as authentic sacred traditions.

Historical field-guide reference: Smithsonian National Museum of the American Indian, [Native Heritage and Identity in the Caribbean](https://americanindian.si.edu/nk360/pdf/Taino-Gallery-Guide-English.pdf).